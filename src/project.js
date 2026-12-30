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

const DEFINES = '(?:def|class|function\\*?|func|fn|const|let|var|val|interface|type|struct|enum|trait|module)';
const COMMON = new Set(`and async await break case catch class const continue def default del elif else enum
  except export extends false finally for from func function global if import in interface is lambda let
  new none not null or pass print private protected public raise return self static struct super switch
  this throw true try type undefined val var void while with yield int str string bool float len range
  console log document window name value data key index item list dict`.split(/\s+/));

async function scan(root) {
  const files = new Map(); // relative path -> text
  const about = [];
  const queue = [''];
  while (queue.length && files.size < MAX_FILES) {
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
  const open = hits.filter((h) => title.includes(path.posix.basename(h.file)));
  const pick = open.length === 1 ? open[0] : hits.length === 1 ? hits[0] : null;
  return { pick, count: hits.length };
}

// Definitions of names the snippet uses, and places that use names the snippet defines.
function references(project, snippet, here) {
  const names = [...new Set(snippet.match(/[A-Za-z_$][\w$]{2,}/g))].filter((n) => !COMMON.has(n.toLowerCase()));
  if (!names.length) return [];
  const esc = (n) => n.replace(/\$/g, '\\$');
  const own = names.filter((n) => new RegExp(`${DEFINES}\\s+${esc(n)}(?![\\w$])`).test(snippet));
  const defined = new RegExp(`${DEFINES}\\s+(${names.map(esc).join('|')})(?![\\w$])`);
  const used = own.length && new RegExp(`(?<![\\w$])(${own.map(esc).join('|')})(?![\\w$])`);
  const last = here ? here.line + snippet.trim().split('\n').length : 0;
  const found = new Map();

  for (const [file, text] of project.files) {
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      if (here?.file === file && i + 1 >= here.line && i + 1 < last) return;
      const def = line.match(defined);
      const hit = def ?? (used && line.match(used));
      if (!hit) return;
      const kind = def ? 'defined' : 'used';
      if (def && own.includes(hit[1])) return; // same name defined twice, not a link
      const key = kind === 'defined' ? `d:${hit[1]}` : `u:${hit[1]}:${file}`;
      // Keep the best match: top-level over indented (likely a local variable), and anything over an import.
      const depth = /^\s*(import|from|#include|use|using)\b/.test(line) ? 999 : line.search(/\S/);
      if (found.has(key) && found.get(key).depth <= depth) return;
      found.set(key, { name: hit[1], kind, file, line: i + 1, depth, text: lines.slice(i, i + (def ? 12 : 1)).join('\n').slice(0, 1200) });
    });
  }
  const all = [...found.values()];
  return ['defined', 'used'].flatMap((k) => all.filter((r) => r.kind === k).slice(0, 8));
}

function around(project, here, length, span = 40) {
  const lines = project.files.get(here.file).split('\n');
  const from = Math.max(0, here.line - 1 - span);
  const imports = from > 25 ? lines.slice(0, 25).join('\n') + '\n...\n' : '';
  return (imports + lines.slice(from, here.line - 1 + length + span).join('\n')).slice(0, 12_000);
}

const FILLER = new Set(`about are can code does explain file files find give help how into its know like make many me
  mean need please project show tell that the their them then there they this what when where which who why will work
  works would you your`.split(/\s+/));

// The parts of the project most likely to answer a question, by plain word matching.
function search(project, question, max = 6, span = 60) {
  const words = [...new Set(question.toLowerCase().match(/[\p{L}\d_$]{3,}/gu))].filter((w) => !FILLER.has(w)).map((w) => w.slice(0, 7).replace(/s$/, ''));
  const hits = [];
  for (const [file, text] of project.files) {
    const lower = text.toLowerCase();
    const inText = words.filter((w) => lower.includes(w));
    const score = inText.length + 3 * words.filter((w) => file.toLowerCase().includes(w)).length;
    if (score) hits.push({ file, text, lower, inText, score });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, max).map(({ file, text, lower, inText }) => {
    // Show the stretch of the file that mentions the most of the question.
    const per = lower.split('\n').map((line) => inText.filter((w) => line.includes(w)).length);
    let best = 0;
    let bestSum = -1;
    for (let from = 0; from < per.length; from += span / 2) {
      const sum = per.slice(from, from + span).reduce((a, b) => a + b, 0);
      if (sum > bestSum) { best = from; bestSum = sum; }
    }
    const part = text.split('\n').slice(best, best + span).map((l, i) => `${best + i + 1}| ${l}`);
    return { file, text: part.join('\n').slice(0, 6000) };
  });
}

const brief = (project, max = 200) =>
  `Project: ${project.name}\n${project.about}\n--- files (${project.files.size})\n${[...project.files.keys()].slice(0, max).join('\n')}`;

module.exports = { scan, locate, references, around, search, brief };
