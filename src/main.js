const { app, Menu, Tray, clipboard, dialog, globalShortcut, ipcMain, nativeImage, shell } = require('electron');
const path = require('node:path');
const settings = require('./settings');
const windows = require('./windows');
const capture = require('./capture');
const { realPath, scan, locate, references, around, search, brief } = require('./project');
const { roomFor, chat, transcribe, objects, explainMessages, tourMessages, projectMessages, followUp } = require('./ai');

const MAX_LINES = 300;
const MAX_CHARS = 30_000;
const { toCard, toPill } = windows;
const openCard = () => windows.focusCard(settings.get().glass);

let tray;
let project = null;
let history = []; // the finished conversation on screen, empty while notes are being written
let shown = { code: '', title: '', first: 1 }; // the code on screen, to tell a follow-up from a new question
let running = null;

// ---------- asking the AI ----------

const service = () => ({ ...settings.get(), key: settings.key() });
const room = () => roomFor(settings.get().baseUrl);

async function run(messages, onText) {
  running?.abort();
  const mine = running = new AbortController();
  const live = (text) => { if (!mine.signal.aborted) onText(text); };
  try {
    // Free models sometimes answer with nothing, so an empty reply gets one more try.
    const reply = await chat(service(), messages, live, mine.signal) || await chat(service(), messages, live, mine.signal);
    if (!reply) throw new Error('The model sent an empty reply. Try again, or pick another model in Settings.');
    return mine.signal.aborted ? null : reply;
  } catch (err) {
    if (!mine.signal.aborted) toCard('error', { message: err.message });
    return null;
  }
}

async function writeNotes(messages) {
  history = [];
  let count = 0;
  const named = new Set();
  const reply = await run(messages, objects((item) => {
    if (item.t === 'file') {
      item.path = realPath(project, item.path);
      if (!item.path || named.has(item.path + item.line)) return; // made up, or named before
      named.add(item.path + item.line);
      if (!(item.line >= 1 && item.line <= project.files.get(item.path).split('\n').length)) delete item.line;
    }
    count++;
    toCard('item', { item });
  }));
  if (reply === null) return;
  if (!count) toCard('item', { item: { t: 'summary', text: reply } }); // it ignored the format: still show its words
  history = [...messages, { role: 'assistant', content: reply }];
  toCard('done');
}

const tidy = (text) => text.replace(/\r\n/g, '\n').replace(/^\s*\n/, '').trimEnd();

async function loadProject() {
  project = settings.get().project ? await scan(settings.get().project) : null; // read fresh, so edits are always seen
  return project;
}

async function explain(code, title, question) {
  let lines = code.split('\n');
  if (lines.length > MAX_LINES || code.length > MAX_CHARS) {
    return toCard('error', { message: `That is ${lines.length} lines. Select up to ${MAX_LINES} at a time, or ask about the whole project.` });
  }
  running?.abort();
  toCard('reading');
  const found = await loadProject();
  const where = found ? locate(found, code, title) : { pick: null, count: 0 };
  const here = where.pick;
  const refs = found ? references(found, code, here) : [];
  const first = here?.line ?? 1;
  // A quick drag often misses the first or last letters, so whole lines are shown.
  if (here && lines.length > 1) lines = found.files.get(here.file).split('\n').slice(first - 1, first - 1 + lines.length);
  shown = { code, title, first };
  toCard('explain', {
    lines, first, here, question, count: where.count, project: found?.name,
    refs: refs.map(({ name, kind, file, line }) => ({ name, kind, file, line })),
  });
  await writeNotes(explainMessages({
    lines, here, refs, question, room: room(),
    brief: found && brief(found),
    context: here && around(found, here, lines.length),
  }));
}

async function aboutProject(question, cursorLine = '') {
  running?.abort();
  toCard('reading');
  const found = await loadProject();
  if (!found) return toCard('error', { message: 'Select some code first, or choose a project folder in Settings.' });
  if (!found.files.size) return toCard('error', { message: `No code files found in ${settings.get().project}.` });
  shown = { code: '', title: '', first: 1 };
  toCard('project', { project: found.name, count: found.files.size, question });
  await writeNotes(question ? projectMessages(question, brief(found), search(found, `${question} ${cursorLine}`), cursorLine, room()) : tourMessages(found, brief(found), room()));
}

async function askMore(question) {
  toCard('asked', { question });
  const messages = followUp(history, question, shown.first);
  const reply = await run(messages, (text) => toCard('answer', { text }));
  if (reply === null) return;
  history = [...messages, { role: 'assistant', content: reply }];
  toCard('done');
}

// One place decides what a question is about: the selected code, what is on screen, or the project.
async function answer(question, { code = '', title = '', cursorLine = '' } = {}) {
  const open = windows.cardVisible();
  if (code && !(open && code === shown.code)) return explain(code, title, question);
  if (open && history.length) return askMore(question);
  if (open && shown.code) return explain(shown.code, shown.title, question); // its notes failed or are not finished
  return aboutProject(question, cursorLine);
}

// With nothing selected, editors like VS Code copy the whole line the cursor is on.
function selected({ text, title }) {
  const line = /^[^\n]*\n$/.test(text);
  return line ? { cursorLine: text.trim(), title } : { code: tidy(text), title };
}

// Settings open by themselves when there is nothing to ask with.
function missingSetup() {
  if (settings.ready()) return false;
  openCard();
  toCard('settings', { settings: settings.visible() });
  return true;
}

// ---------- hotkeys ----------

// A held key fires again after about half a second, then many times a second. Only the first press counts.
function once(action) {
  let first = 0;
  let last = 0;
  return () => {
    const now = Date.now();
    const held = now - last < 400 || now - first < 1100;
    last = now;
    if (held) return;
    first = now;
    action();
  };
}

async function explainSelection() {
  if (missingSetup()) return;
  const [{ text, title }] = await Promise.all([capture.selection(), windows.look(settings.get().glass, true)]);
  windows.showCard();
  const code = tidy(text);
  if (code) await explain(code, title); else toCard('empty');
}

let voice = null; // { selection } from the hotkey press until the question is answered
async function askByVoice(fromCard = false) {
  if (voice) return toPill('finish');
  if (missingSetup()) return;
  // The selection is taken now, before the cursor moves on. Asking from the card is about what the card shows.
  const mine = voice = { selection: fromCard ? { text: '', title: '' } : capture.selection() };
  globalShortcut.register('Escape', cancelVoice);
  toPill('listen');
  await windows.look(settings.get().glass);
  if (voice === mine) windows.showPill();
}

function endVoice(message) {
  globalShortcut.unregister('Escape');
  voice = null;
  if (!message) return windows.hidePill();
  windows.showPill();
  toPill('message', { text: message });
}

function cancelVoice() {
  toPill('cancel');
  endVoice();
}

async function heard(wav) {
  if (!voice) return;
  const mine = voice;
  globalShortcut.unregister('Escape');
  try {
    const question = await transcribe(service(), wav);
    const selection = selected(await mine.selection);
    if (!question) return endVoice('I did not catch that');
    endVoice();
    const place = !windows.cardVisible(); // leave an open card where the reader put it
    const reply = answer(question, selection);
    if (place) windows.showCard();
    await reply;
  } catch (err) {
    endVoice();
    openCard();
    toCard('error', { message: `Voice: ${err.message}` });
  }
}

function bindHotkeys({ explainKey, askKey }) {
  globalShortcut.unregisterAll();
  return [[explainKey, once(explainSelection)], [askKey, once(() => askByVoice())]]
    .filter(([keys, action]) => { try { return !globalShortcut.register(keys, action); } catch { return true; } })
    .map(([keys]) => keys);
}

// ---------- messages from the windows ----------

ipcMain.handle('settings', () => settings.visible());
ipcMain.handle('save', (_e, changes) => {
  try {
    const next = settings.check(changes);
    const taken = bindHotkeys(next);
    if (taken.length) {
      bindHotkeys(settings.get());
      throw new Error(`${taken.join(' and ')} is used by another app. Choose a different hotkey.`);
    }
    settings.store(next);
    if (!next.glass) windows.clearGlass();
    return { settings: settings.visible() };
  } catch (err) {
    return { error: err.message };
  }
});
ipcMain.handle('pick-project', async () => (await dialog.showOpenDialog(windows.card(), { properties: ['openDirectory'] })).filePaths[0] ?? null);
ipcMain.handle('copy', (_e, text) => clipboard.writeText(text));
ipcMain.on('explain-clipboard', async () => {
  if (missingSetup()) return;
  const code = tidy(await clipboard.readText());
  if (code) explain(code, ''); else toCard('empty');
});
ipcMain.on('tour', () => { if (!missingSetup()) aboutProject(); });
ipcMain.on('ask', (_e, { question, aboutProject: fresh }) => {
  if (missingSetup()) return;
  if (fresh) aboutProject(question); else answer(question);
});
ipcMain.on('heard', (_e, wav) => heard(wav));
ipcMain.on('not-heard', (_e, reason) => { if (voice) endVoice(reason); });
ipcMain.on('listen', () => askByVoice(true));
ipcMain.on('resize', (_e, size) => windows.resizeCard(size));
ipcMain.on('hide', windows.hideCard);
ipcMain.on('pill-done', windows.hidePill);
ipcMain.on('open', (_e, { file, line }) => {
  // Opens in VS Code by link. Never opens the file directly: Windows would run a .py or .bat.
  if (!project?.files.has(file)) return;
  const full = path.join(project.root, file).replace(/\\/g, '/').replace(/^\//, '');
  shell.openExternal(`vscode://file/${encodeURI(full).replace(/[#?]/g, encodeURIComponent)}:${Number(line) || 1}`);
});

// ---------- start ----------

async function start() {
  await app.whenReady();
  settings.load();
  capture.start();
  await windows.create();
  app.on('second-instance', openCard);
  let quitting = false;
  app.on('before-quit', () => { quitting = true; });
  windows.card().on('close', (e) => { if (!quitting) { e.preventDefault(); windows.hideCard(); } });

  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'ui/tray.png')));
  tray.setToolTip('Margin');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Margin', click: openCard },
    { label: 'Quit', click: () => app.quit() },
  ]));
  tray.on('click', openCard);

  const taken = bindHotkeys(settings.get());
  openCard();
  if (taken.length) toCard('error', { message: `${taken.join(' and ')} is used by another app. Choose a different hotkey in Settings.` });
}

app.on('window-all-closed', () => app.quit());
app.on('will-quit', capture.stop);
if (app.requestSingleInstanceLock()) start(); else app.quit();
