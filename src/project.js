// Reads a project folder and finds what a snippet is connected to. No AI here.
const fs = require('node:fs/promises');
const path = require('node:path');

const SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'vendor', 'env', 'venv', 'site-packages', '__pycache__', 'coverage']);
// Code only, and none of the places where passwords usually live.
const CODE = /\.(js|jsx|ts|tsx|mjs|cjs|py|java|kt|c|h|cc|cpp|hpp|cs|go|rs|rb|php|swift|dart|lua|luau|gd|sql|sh|ps1|html|css|scss|vue|svelte)$/i;
const PRIVATE = /^\.|(^|[-_.])(config|settings|secrets?|credentials?)\.\w+$/i;
const ABOUT = /^(readme(\.\w+)?|package\.json|requirements\.txt|pyproject\.toml|cargo\.toml|go\.mod|pom\.xml)$/i;
const MAX_FILES = 5000;
const MAX_BYTES = 300_000;
const MAX_FOLDERS = 10_000; // in case someone picks their whole disk

// Lines that define a name, in most languages. Anchored to the start of the line, so comments do not count.
const BEFORE = String.raw`(?:export|default|public|private|protected|internal|static|abstract|final|sealed|async|unsafe|extern|inline|open|override|data|partial|suspend|local|declare|typedef|pub(?:\([^)]*\))?)`;
const DEFINES = [
  new RegExp(String.raw`^\s*(?:${BEFORE}\s+)*(?:def|class|function\*?|func(?:\s*\([^)]*\))?|fun|fn|interface|type|struct|enum|trait|module|object|record|protocol)\s+([\w$]+)`),
  /^\s+(?:(?:static|async|get|set)\s+|\*\s*)*([\w$]+)\s*\([^()]*\)\s*\{\s*$/, // a method in a class
  /^(?:export\s+)?(?:const|let|var|val|static)\s+([\w$]+)/, // indented ones are local, so they do not count
  /^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)/,
  /^#define\s+(\w+)/,
];
const TYPED = /\.(java|cs|c|h|cc|cpp|hpp|dart)$/i;
const TYPED_FUNCTION = /^\s*(?!(?:return|new|else|throw|await|case|delete|goto|using)\b)(?:[\w:<>[\],.?&~@]+[\s*&]+)+([\w~]+)\s*\([^;]*$/;
const IMPORT = /^\s*(import|from|#include|use|using|export \{|(const|let|var) .*\brequire\()/;
const COMMENT = /^\s*(\/\/|#(?!define)|\/?\*|--|<!--)/;

function defines(line, file) {
  if (COMMENT.test(line)) return null;
  for (const pattern of DEFINES) {
    const name = line.match(pattern)?.[1];
    if (name) return name;
  }
  return TYPED.test(file) ? line.match(TYPED_FUNCTION)?.[1] ?? null : null;
}

const COMMON = new Set(`and async await break case catch class const continue def default del elif else enum
  except export extends false finally for from func function global if import in interface is lambda let
  new none not null or pass print private protected public raise return self static struct super switch
  this throw true try type undefined val var void while with yield int str string bool float len range
  console log document window name value data key index item list dict`.split(/\s+/));

async function scan(root) {
  const files = new Map(); // relative path -> text
  const about = [];
  const queue = [''];
  for (let folders = 0; queue.length && files.size < MAX_FILES && folders < MAX_FOLDERS; folders++) {
    const dir = queue.shift();
    const entries = await fs.readdir(path.join(root, dir), { withFileTypes: true }).catch(() => []);
    await Promise.all(entries.map(async (e) => {
      const rel = path.posix.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP.has(e.name) && !e.name.startsWith('.')) queue.push(rel);
        return;
      }
      const isAbout = !dir && ABOUT.test(e.name);
      if (!e.isFile() || !(isAbout || (CODE.test(e.name) && !PRIVATE.test(e.name)))) return;
      const full = path.join(root, rel);
      const stat = await fs.stat(full).catch(() => null);
      if (!stat || stat.size > MAX_BYTES) return;
      const text = (await fs.readFile(full, 'utf8').catch(() => '')).replace(/\r\n/g, '\n');
      if (isAbout) about.push(`--- ${rel}\n${text.slice(0, 2000)}`);
      else files.set(rel, text);
    }));
  }
  // Files near the top come first: they say the most about a project.
  const order = (f) => `${String(f.split('/').length).padStart(3, '0')}${f}`;
  const sorted = new Map([...files].sort(([a], [b]) => (order(a) < order(b) ? -1 : 1)));
  return { root, name: path.basename(root), files: sorted, about: about.sort().join('\n') };
}

const lineAt = (text, index) => text.slice(0, index).split('\n').length;

// Where the snippet lives, if there is only one such place. The editor's window title settles ties between files.
function locate(project, snippet, title = '') {
  const needle = snippet.trim();
  const hits = [];
  for (const [file, text] of project.files) {
    for (let at = text.indexOf(needle); at >= 0 && hits.length < 1000; at = text.indexOf(needle, at + needle.length)) {
      hits.push({ file, line: lineAt(text, at) });
    }
  }
  const open = hits.filter((h) => new RegExp(`(^|[^\\w.-])${escaped(path.posix.basename(h.file))}($|[^\\w.-])`).test(title));
  const pick = open.length === 1 ? open[0] : hits.length === 1 ? hits[0] : null;
  return { pick, count: hits.length };
}

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Which file each imported name comes from, as a pattern, for Python and JavaScript.
function imports(text, folder) {
  const from = new Map();
  const add = (names, module) => {
    const python = !module.includes('/') && module.match(/^\.*/)[0].length; // one dot is this folder, two the one above
    const plain = module.replace(/\.(js|ts|mjs|cjs|jsx|tsx)$/, '');
    const place = python ? path.posix.join(folder, '../'.repeat(python - 1), plain.slice(python).replace(/\./g, '/'))
      : module.startsWith('.') ? path.posix.join(folder, plain) : plain.replace(/\./g, '/');
    const file = new RegExp(`${module.startsWith('.') ? '^' : '(^|/)'}${escaped(place)}(/index|/__init__)?\\.\\w+$`);
    for (const name of names.match(/[\w$]+/g) ?? []) from.set(name, file);
  };
  for (const [, module, names] of text.matchAll(/^\s*from\s+([.\w]+)\s+import\s+(\([^)]*\)|[^\n]*)/gm)) add(names, module);
  for (const [, names, module] of text.matchAll(/^\s*(?:import|const|let|var)\s+([^;'"=]*?)\s*(?:from|=\s*require\()\s*['"]([^'"]+)['"]/gm)) add(names, module);
  return from;
}

// Definitions of names the snippet uses, and places that use names the snippet defines.
function references(project, snippet, here) {
  const names = [...new Set(snippet.match(/[A-Za-z_$][\w$]{2,}/g))].filter((n) => !COMMON.has(n.toLowerCase()));
  if (!names.length) return [];
  const text = here ? project.files.get(here.file) : snippet;
  const size = snippet.trim().split('\n').length;
  const first = here ? here.line - 1 : 0;
  const lines = text.split('\n').slice(first, here ? first + size : undefined);
  const own = new Set(lines.map((line) => defines(line, here?.file ?? '')).filter((n) => names.includes(n)));
  const folder = here ? path.posix.dirname(here.file) : '';
  const from = imports(text, folder);
  const any = new RegExp(`(?<![\\w$])(?:${names.map(escaped).join('|')})(?![\\w$])`, 'g');

  // Lower is closer: the file it is imported from, this file, this folder, anywhere.
  const distance = (file, name) => {
    if (from.get(name)?.test(file)) return 0;
    if (file === here?.file) return 1;
    return path.posix.dirname(file) === folder ? 2 : 3;
  };

  const defined = new Map(); // name -> its definitions
  const used = new Map(); // name and file -> best line
  for (const [file, body] of project.files) {
    if (body.search(any) < 0) continue;
    body.split('\n').forEach((line, i) => {
      if (here?.file === file && i >= first && i < first + size) return;
      const found = line.match(any);
      if (!found) return;
      const name = defines(line, file);
      const at = { file, line: i + 1, depth: line.search(/\S/), index: i };
      if (name && found.includes(name)) {
        if (!own.has(name)) defined.set(name, [...(defined.get(name) ?? []), { ...at, distance: distance(file, name) }]);
        return;
      }
      for (const n of new Set(found)) {
        if (!own.has(n)) continue;
        const rank = COMMENT.test(line) ? 1000 : IMPORT.test(line) ? 999 : at.depth;
        const key = `${n}:${file}`;
        if (!used.has(key) || used.get(key).rank > rank) used.set(key, { ...at, name: n, rank });
      }
    });
  }

  const show = (r, name, kind, length) => ({
    name, kind, file: r.file, line: r.line,
    text: project.files.get(r.file).split('\n').slice(r.index, r.index + length).join('\n').slice(0, 1200),
  });
  const definitions = names.flatMap((name) => {
    const all = (defined.get(name) ?? []).sort((a, b) => a.distance - b.distance || a.depth - b.depth);
    // A name defined all over the project, and nowhere near, is a common word. A guess would mislead.
    return all.length && !(all[0].distance === 3 && all.length > 3) ? [{ ...all[0], name }] : [];
  }).sort((a, b) => a.distance - b.distance);
  const uses = [...used.values()].filter((r) => r.rank < 1000).sort((a, b) => a.rank - b.rank);
  return [...definitions.slice(0, 8).map((r) => show(r, r.name, 'defined', 12)), ...uses.slice(0, 8).map((r) => show(r, r.name, 'used', 1))];
}

function around(project, here, length, span = 40) {
  const lines = project.files.get(here.file).split('\n');
  const from = Math.max(0, here.line - 1 - span);
  const imports = from > 25 ? lines.slice(0, 25).join('\n') + '\n...\n' : '';
  return (imports + lines.slice(from, here.line - 1 + length + span).join('\n')).slice(0, 12_000);
}

const FILLER = new Set(`about and any are been but can code could does each explain file files find for from get give
  has have help how if in into is it its know like make many me mean need of on or please project return returns should
  show tell that the their them then there they this to use used uses using was way what when where which who why will
  with work works would you your`.split(/\s+/));

// The parts of the project most likely to answer a question, by word matching. Rare words count for more, and so
// do words in the name of a function or file.
function search(project, question, max = 9, span = 40) {
  const words = [...new Set(question.toLowerCase().match(/[\p{L}\d]{2,}/gu))].filter((w) => !FILLER.has(w)).map(stem);
  const texts = [...project.files].map(([file, text]) => ({ file, text, lower: text.toLowerCase(), path: file.toLowerCase() }));
  const rarity = new Map(words.map((w) => {
    const having = texts.filter((t) => t.lower.includes(w) || t.path.includes(w)).length;
    return [w, having ? Math.log(1 + texts.length / having) : 0];
  }));

  const parts = [];
  for (const { file, text, lower, path: name } of texts) {
    const inFile = words.filter((w) => lower.includes(w));
    const inPath = words.reduce((sum, w) => sum + (name.includes(w) ? rarity.get(w) : 0), 0);
    if (!inFile.length && !inPath) continue;
    const lines = text.split('\n');
    const small = lower.split('\n');
    const hits = small.map((line) => inFile.filter((w) => line.includes(w)));
    const named = hits.map((hit, i) => (hit.length ? defines(lines[i], file)?.toLowerCase() : null));
    for (let from = 0; from < lines.length; from += span / 2) {
      let score = 0;
      for (const w of inFile) {
        let count = 0;
        let inName = false;
        for (let i = from; i < Math.min(from + span, lines.length); i++) {
          if (!hits[i].includes(w)) continue;
          count++;
          inName ||= Boolean(named[i]?.includes(w));
        }
        if (count) score += rarity.get(w) * (1 + Math.min(count - 1, 4) * 0.12 + (inName ? 1.2 : 0));
      }
      // Tests talk about everything but explain little.
      parts.push({ file, lines, from, score: (score + inPath * 0.6) * (/(^|[/_.-])(tests?|spec)([/_.-]|$)/.test(name) ? 0.6 : 1) });
    }
  }

  const chosen = [];
  for (const part of parts.sort((a, b) => b.score - a.score)) {
    const same = chosen.filter((c) => c.file === part.file);
    if (same.length === 3 || same.some((c) => Math.abs(c.from - part.from) < span)) continue;
    chosen.push(part);
    if (chosen.length === max) break;
  }
  return chosen.map(({ file, lines, from }) => ({
    file, text: lines.slice(from, from + span).map((l, i) => `${from + i + 1}| ${l}`).join('\n').slice(0, 5000),
  }));
}

// Enough of a word to match its other forms: "refunds" and "refunded" both find refund_order.
const stem = (word) => (word.length > 4 ? word.replace(/(ations?|ings?|ed|es|s|e)$/, '').slice(0, 9) : word);

const brief = (project, max = 200) =>
  `Project: ${project.name}\n${project.about}\n\nALL FILES\n${[...project.files.keys()].slice(0, max).join('\n')}`;

// The project file a model means, even when it adds a folder in front or leaves one out.
function realPath(project, said) {
  const name = String(said).replace(/\\/g, '/').replace(/^(\.?\/)+/, '');
  if (project.files.has(name)) return name;
  const like = [...project.files.keys()].filter((file) => name.endsWith(`/${file}`) || file.endsWith(`/${name}`));
  return like.length === 1 ? like[0] : null;
}

module.exports = { realPath, scan, locate, references, around, search, brief };
