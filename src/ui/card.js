const $ = (id) => document.getElementById(id);
const form = $('settings');
let page = null; // what is on screen: { lines, first, notes }
let answer = null; // { el, text } while a reply streams
let speaks = false;
let hasProject = false;
let hidden = false; // a hidden card stays quiet
let before = null; // what Settings was opened over
let finished = false; // the notes on screen are complete

// Every string from the model goes in as text, never as HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function show(view) {
  for (const id of ['home', 'notes', 'settings']) $(id).hidden = id !== view;
  $('ask').hidden = view === 'settings' || (view === 'home' && !hasProject);
  $('copy').hidden = view !== 'notes' || !finished;
  if (view === 'home') waiting(false);
  if (view === 'notes') arrange();
}

function status(text, isError = false) {
  $('status').textContent = text;
  $('status').classList.toggle('error', isError);
}

// Until the notes are finished there is nothing to ask a follow-up about.
function waiting(on) {
  $('ask').inert = on;
  $('question').placeholder = on ? 'Writing…' : $('home').hidden ? 'Ask a follow-up' : 'Ask about your project';
}

function openPage(title, question = '') {
  page = null;
  $('title').textContent = title;
  for (const id of ['summary', 'rows', 'files', 'flow', 'refs', 'thread']) $(id).replaceChildren();
  $('asked').textContent = question;
  finished = hidden = false;
  $('flow-box').hidden = $('refs-box').hidden = true;
  $('notes').scrollTop = 0;
  answer = null;
  show('notes');
  waiting(true);
}

function say(text) {
  speechSynthesis.cancel();
  if (speaks && text && !hidden) speechSynthesis.speak(new SpeechSynthesisUtterance(text.replace(/```[\s\S]*?```|`/g, '')));
}

const fileLink = (file, line) => el('button', {
  className: 'link', textContent: line ? `${file}:${line}` : file, title: 'Open in VS Code', onclick: () => margin.open(file, line),
});

// ---------- code pouring into its notes ----------

const SVG = 'http://www.w3.org/2000/svg';
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const TOKENS = /(\/\/.*|\/\*.*?(?:\*\/|$)|#(?=\s).*|<!--.*)|("(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|`[^`]*`?)|\b(0x[\da-f]+|\d[\d._]*\w?)\b|\b(and|as|async|await|break|case|catch|class|const|continue|def|del|do|elif|else|enum|except|export|extends|finally|fn|for|from|func|function|if|import|in|interface|is|lambda|let|match|new|not|or|pass|private|public|raise|return|static|struct|switch|throw|try|type|typedef|var|void|while|with|yield|int|float|long|char|bool|double|string|true|false|null|None|True|False|self|this)\b/gi;

function coloured(text) {
  const parts = [];
  let at = 0;
  for (const m of text.matchAll(TOKENS)) {
    const kind = ['comment', 'string', 'number', 'keyword'][m.slice(1).findIndex((g) => g !== undefined)];
    parts.push(text.slice(at, m.index), el('span', { className: kind, textContent: m[0] }));
    at = m.index + m[0].length;
  }
  return [...parts, text.slice(at)];
}

// All the code shows at once, in one piece. Notes join it as they arrive.
function drawCode() {
  page.rows = page.lines.map((text, i) => el('div', {}, el('i', { textContent: page.first + i }), el('span', {}, ...coloured(text || ' '))));
  page.code = el('pre', { className: 'code' }, ...page.rows);
  page.code.style.setProperty('--digits', String(page.first + page.lines.length).length);
  page.pour = document.createElementNS(SVG, 'svg');
  page.column = el('div', { className: 'column' });
  $('rows').replaceChildren(page.code, page.pour, page.column);
}

function light(note, on) {
  note.el.classList.toggle('lit', on);
  note.shape.classList.toggle('lit', on);
  page.rows.slice(note.from, note.to).forEach((row) => row.classList.toggle('lit', on));
}

function addNote({ from, to, label, what, why }) {
  const start = Number(from) - 1; // the model numbers the lines 1, 2, 3
  const { notes, lines } = page;
  if (!(start >= 0 && start < lines.length) || notes.has(start)) return;
  // Models often write 1 to 2, 2 to 3. Where a note starts is what they mean, so the one before gives way.
  for (const n of notes.values()) if (n.from < start && n.to > start) n.to = start;
  const next = Math.min(lines.length, ...[...notes.keys()].filter((s) => s > start));
  const note = { from: start, to: Math.min(Math.max(Number(to) || 0, start + 1), next), label: words(label).replaceAll('`', ''), what: words(what), why: words(why), born: performance.now() };
  note.el = el('div', { className: 'note' }, el('b', { textContent: note.label }), el('p', {}, ...formatted(note.what)),
    ...(note.why ? [el('p', { className: 'why' }, ...formatted(note.why))] : []));
  note.shape = document.createElementNS(SVG, 'path');
  notes.set(start, note);
  page.pour.append(note.shape);
  const after = [...notes.keys()].filter((s) => s > start).sort((a, b) => a - b)[0];
  page.column.insertBefore(note.el, after === undefined ? null : notes.get(after).el);
  note.el.onmouseenter = () => light(note, true);
  note.el.onmouseleave = () => light(note, false);
  for (let i = start; i < note.to; i++) {
    page.rows[i].onmouseenter = () => light(note, true);
    page.rows[i].onmouseleave = () => light(note, false);
  }
  note.el.style.opacity = 0;
  arrangeSoon();
}

let arranging = 0;
function arrangeSoon() {
  arranging ||= requestAnimationFrame(() => { arranging = 0; arrange(); });
}

// Each note sits level with its code, or right under the note before it when there is no room.
function arrange() {
  if (!page) return;
  const inOrder = [...page.notes.values()].sort((a, b) => a.from - b.from);
  // Neighbours get different shades, so the eye can follow each one across.
  inOrder.forEach((n, k) => { for (const part of [n.el, n.shape]) part.style.setProperty('--shade', (k % 4) * 42); });
  page.rows.forEach((row, i) => {
    const k = inOrder.findIndex((n) => n.from <= i && i < n.to);
    row.classList.toggle('noted', k >= 0);
    row.style.setProperty('--shade', (k % 4) * 42);
  });
  let bottom = 0;
  for (const { el: note, from } of inOrder) {
    const gap = Math.max(bottom ? 6 : 0, page.rows[from].offsetTop - bottom);
    note.style.marginTop = `${gap}px`;
    bottom += gap + note.offsetHeight;
  }
  // Short code stays in view while longer notes scroll past it.
  page.code.style.top = `${Math.min(0, $('notes').clientHeight - 96 - page.code.offsetHeight)}px`;
  pour();
}

// Draws the liquid between the code and the notes, for wherever both are right now.
function pour() {
  if (!page || $('notes').hidden) return;
  const box = $('rows').getBoundingClientRect();
  const x0 = page.code.getBoundingClientRect().right - box.left;
  const x1 = page.column.getBoundingClientRect().left - box.left;
  let moving = false;
  for (const n of page.notes.values()) {
    const age = calm.matches ? 1 : Math.min(1, (performance.now() - n.born) / 520);
    moving ||= age < 1;
    const run = 1 - (1 - Math.min(1, age / 0.62)) ** 3; // reaches across fast, then settles
    const fill = Math.max(0, (age - 0.4) / 0.6) ** 0.7; // and spreads into the note
    const code = [page.rows[n.from].getBoundingClientRect().top + 1, page.rows[n.to - 1].getBoundingClientRect().bottom - 1].map((y) => y - box.top);
    const side = n.el.getBoundingClientRect();
    const note = [side.top, side.bottom].map((y, i) => code[i] + (y - box.top - code[i]) * run);
    const x = x0 + (x1 - x0) * run;
    const bend = (x - x0) * 0.55;
    const right = x + (side.right - box.left - x1) * fill;
    const r = Math.min(16, (right - x) / 2);
    n.shape.setAttribute('d', `M${x0} ${code[0]}C${x0 + bend} ${code[0]} ${x - bend} ${note[0]} ${x} ${note[0]}H${right - r}Q${right} ${note[0]} ${right} ${note[0] + r}V${note[1] - r}Q${right} ${note[1]} ${right - r} ${note[1]}H${x}C${x - bend} ${note[1]} ${x0 + bend} ${code[1]} ${x0} ${code[1]}Z`);
    n.el.style.opacity = age < 0.55 ? 0 : 1;
  }
  if (moving) requestAnimationFrame(pour);
}

$('notes').addEventListener('scroll', pour, { passive: true });
new ResizeObserver(arrange).observe($('rows'));
document.fonts.ready.then(arrange);

// Models sometimes send a list or an object where a sentence belongs.
const words = (value) => (typeof value === 'string' ? value.replace(/\\([_*`#])/g, '$1') : value == null ? '' : [value].flat().map((v) => (typeof v === 'object' ? Object.values(v ?? {}).join(' ') : v)).join(' '));

function addItem(item) {
  if (item.t === 'summary') {
    const first = !$('summary').textContent; // some models repeat it at the end
    $('summary').replaceChildren(...formatted(words(item.text)));
    if (first) say(words(item.text));
  }
  if (item.t === 'note' && page) addNote(item);
  if (item.t === 'file') $('files').append(el('li', {}, el('div', {}, fileLink(item.path, item.line), el('p', {}, ...formatted(words(item.note))))));
  if (item.t === 'flow' && Array.isArray(item.steps)) {
    const steps = item.steps.filter((s) => s?.name);
    const here = steps.filter((s) => s.here).length === 1; // some models mark every step
    $('flow').replaceChildren(...steps.map((s) => el('li', {}, el('div', { className: here && s.here ? 'here' : '' }, el('b', { textContent: words(s.name).replaceAll('`', '') }), el('span', { textContent: words(s.note).replaceAll('`', '') })))));
    $('flow-box').hidden = !steps.length;
  }
}

// Backtick code only; the rest stays plain.
function formatted(text) {
  return text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]+`)/).map((part) => {
    if (part.startsWith('```')) return el('pre', { textContent: part.replace(/^```\w*\n?|\n?```$/g, '') });
    if (part.length > 2 && part.startsWith('`')) return el('code', { textContent: part.slice(1, -1) });
    return part;
  });
}

// The page as Markdown, to keep with your study notes.
function asMarkdown() {
  const parts = [`# ${$('title').textContent}`, $('asked').textContent && `**${$('asked').textContent}**`, $('summary').textContent];
  if (page) {
    for (const n of [...page.notes.values()].sort((a, b) => a.from - b.from)) {
      parts.push(`\`\`\`\n${page.lines.slice(n.from, n.to).join('\n')}\n\`\`\``, `**${n.label}**: ${n.what}${n.why ? ` ${n.why}` : ''}`);
    }
  }
  for (const li of $('files').children) parts.push(`- \`${li.querySelector('.link').textContent}\`: ${li.querySelector('p').textContent}`);
  const steps = [...$('flow').children].map((li) => li.querySelector('b').textContent);
  if (steps.length) parts.push(`${$('flow-title').textContent}: ${steps.join(' → ')}`);
  for (const p of $('thread').children) parts.push(p.className === 'asked' ? `**${p.textContent}**` : p.dataset.text);
  return `${parts.filter(Boolean).join('\n\n')}\n`;
}

const readable = (keys) => keys.replace(/control/i, 'Ctrl').replaceAll('+', ' + ');

function fillSettings(s) {
  for (const name of ['project', 'model', 'baseUrl', 'voiceUrl', 'voiceModel', 'explainKey', 'askKey']) form.elements[name].value = s[name];
  form.elements.speak.checked = s.speak;
  form.elements.glass.checked = s.glass;
  form.elements.key.value = '';
  form.elements.key.placeholder = s.hasKey ? 'Saved. Type to replace it.' : 'sk-or-...';
  $('explain-key').textContent = readable(s.explainKey);
  $('ask-key').textContent = readable(s.askKey);
  $('home-note').textContent = s.project ? `Project: ${s.project}` : 'Choose a project folder in Settings to see how the code connects to the rest.';
  speaks = s.speak;
  hasProject = Boolean(s.project);
  $('tour').hidden = !hasProject;
}

function openSettings(s) {
  if (form.hidden) before = $('notes').hidden ? null : { title: $('title').textContent, status: $('status').textContent };
  fillSettings(s);
  $('title').textContent = 'Settings';
  status(s.ready ? '' : 'Add your key to start');
  $('settings-error').textContent = '';
  show('settings');
}

function closeSettings() {
  if (!before) return goHome();
  $('title').textContent = before.title;
  status(finished ? '' : before.status);
  show('notes');
}

function goHome(message = '') {
  $('title').textContent = 'Margin';
  status(message);
  show('home');
}

function addQuestion({ question }) {
  answer = { el: el('div', { className: 'answer' }), text: '' };
  $('thread').append(el('p', { className: 'asked', textContent: question }), answer.el);
  status('Thinking…');
  finished = hidden = false;
  show('notes');
  answer.el.scrollIntoView({ block: 'end' });
  waiting(true);
}

const events = {
  reading() {
    if (hidden) openPage('Margin'); // a card coming back must not flash its old notes
    status('Reading…');
  },
  explain({ lines, first, here, question, count, project, refs }) {
    openPage(here ? here.file : 'Selected code', question);
    $('flow-title').textContent = 'Where it fits';
    page = { lines, first, notes: new Map() };
    drawCode();
    $('refs').append(...refs.map((r) => el('li', {}, el('b', { textContent: r.name }), ` ${r.kind} in `, fileLink(r.file, r.line))));
    $('refs-box').hidden = !refs.length;
    status(!project ? 'No project chosen, so this is general'
      : here ? 'Writing notes…'
        : count ? `Found in ${count} places. Select more lines to pin it down`
          : `Not found in ${project}, so this is general`);
  },
  project({ project, count, question }) {
    openPage(project, question);
    $('flow-title').textContent = 'How it works';
    status(`Reading ${count} files…`);
  },
  asked: addQuestion,
  item: ({ item }) => addItem(item),
  answer({ text }) {
    if (!answer) return;
    answer.text += text;
    answer.el.dataset.text = answer.text;
    answer.el.replaceChildren(...formatted(answer.text));
    answer.el.scrollIntoView({ block: 'end' });
  },
  done() {
    if (answer) say(answer.text);
    answer = null;
    finished = true;
    waiting(false);
    if (!$('notes').hidden) show('notes');
    if ($('status').textContent.endsWith('…')) status('');
  },
  empty() {
    if ($('notes').hidden) goHome('Nothing was selected');
    else status('Nothing was selected'); // keep the notes that are open
  },
  error({ message }) {
    if (answer) finished = true;
    answer = null;
    waiting(false);
    if (!$('notes').hidden) show('notes');
    status(message, true);
  },
  settings: ({ settings }) => openSettings(settings),
};
margin.onEvent((e) => events[e.type]?.(e));

function hide() {
  hidden = true;
  speechSynthesis.cancel();
  document.querySelector('.glass').classList.add('leaving');
  setTimeout(margin.hide, 120);
}

$('hide').onclick = hide;
document.onkeydown = (e) => { if (e.key === 'Escape') hide(); };
$('talk').onclick = () => margin.listen();
$('grip').onpointerdown = (down) => {
  const { innerWidth: width, innerHeight: height } = window;
  $('grip').setPointerCapture(down.pointerId);
  $('grip').onpointermove = (e) => margin.resize({ width: width + e.screenX - down.screenX, height: height + e.screenY - down.screenY });
  $('grip').onlostpointercapture = () => { $('grip').onpointermove = null; };
};
$('tour').onclick = () => margin.tour();
$('use-clipboard').onclick = () => margin.explainClipboard();
$('copy').onclick = async () => {
  await margin.copy(asMarkdown());
  status('Copied');
};
$('show-settings').onclick = async () => (form.hidden ? openSettings(await margin.settings()) : closeSettings());
$('pick').onclick = async () => {
  const folder = await margin.pickProject();
  if (folder) form.elements.project.value = folder;
};
form.onsubmit = async (e) => {
  e.preventDefault();
  const changes = { ...Object.fromEntries(new FormData(form)), speak: form.elements.speak.checked, glass: form.elements.glass.checked };
  const { settings, error } = await margin.save(changes);
  $('settings-error').textContent = error ?? '';
  if (error) return;
  fillSettings(settings);
  if (settings.ready) closeSettings(); else status('Add your key to start');
};
$('ask').onsubmit = (e) => {
  e.preventDefault();
  const question = $('question').value.trim();
  if (!question) return;
  $('question').value = '';
  margin.ask(question, !$('home').hidden);
};

margin.settings().then((s) => (s.ready ? (fillSettings(s), goHome()) : openSettings(s)));
