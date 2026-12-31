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

// All code shows at once. Notes bracket their own lines as they arrive.
function drawRows(latest) {
  const { lines, first, notes } = page;
  const rows = [];
  for (let i = 0; i < lines.length;) {
    const note = notes.get(i);
    let end = note ? note.to : i + 1;
    if (!note) while (end < lines.length && !notes.has(end)) end++;
    const code = el('pre', {}, ...lines.slice(i, end).map((text, k) => el('div', {}, el('i', { textContent: first + i + k }), el('span', { textContent: text || ' ' }))));
    rows.push(note
      ? el('div', { className: i === latest ? 'row noted new' : 'row noted' }, code, el('div', { className: 'bracket' }), el('div', { className: 'note' },
        el('b', { textContent: note.label }), el('p', { textContent: note.what }),
        ...(note.why ? [el('p', { className: 'why', textContent: note.why })] : [])))
      : el('div', { className: 'row' }, code));
    i = end;
  }
  $('rows').replaceChildren(...rows);
}

function addNote({ from, to, label = '', what = '', why }) {
  let start = Number(from) - 1; // the model numbers the lines 1, 2, 3
  const taken = [...page.notes.entries()].reduce((max, [s, n]) => (s <= start ? Math.max(max, n.to) : max), 0);
  start = Math.max(start, taken); // overlapping notes would hide code
  const next = Math.min(page.lines.length, ...[...page.notes.keys()].filter((s) => s > start));
  const end = Math.min(Number(to), next);
  if (!(start >= 0 && end > start)) return;
  page.notes.set(start, { to: end, label: words(label), what: words(what), why: words(why) });
  drawRows(start);
}

// Models sometimes send a list or an object where a sentence belongs.
const words = (value) => (typeof value === 'string' ? value.replace(/\\([_*`#])/g, '$1') : value == null ? '' : [value].flat().map((v) => (typeof v === 'object' ? Object.values(v ?? {}).join(' ') : v)).join(' '));

function addItem(item) {
  if (item.t === 'summary') {
    const first = !$('summary').textContent; // some models repeat it at the end
    $('summary').textContent = words(item.text);
    if (first) say(words(item.text));
  }
  if (item.t === 'note' && page) addNote(item);
  if (item.t === 'file') $('files').append(el('li', {}, el('div', {}, fileLink(item.path, item.line), el('p', { textContent: words(item.note) }))));
  if (item.t === 'flow' && Array.isArray(item.steps)) {
    const steps = item.steps.filter((s) => s?.name);
    $('flow').replaceChildren(...steps.map((s) => el('li', {}, el('div', { className: s.here ? 'here' : '' }, el('b', { textContent: words(s.name) }), el('span', { textContent: words(s.note) })))));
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
    for (const [start, n] of [...page.notes].sort(([a], [b]) => a - b)) {
      parts.push(`\`\`\`\n${page.lines.slice(start, n.to).join('\n')}\n\`\`\``, `**${n.label}**: ${n.what}${n.why ? ` ${n.why}` : ''}`);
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
    drawRows();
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
    page = null;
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
