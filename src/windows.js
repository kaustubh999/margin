// The two windows: a card with the answer, and a small pill that shows Margin is listening.
// Both are liquid glass: they bend a picture of the screen behind them, taken just before they appear.
const { BrowserWindow, desktopCapturer, screen, session } = require('electron');
const path = require('node:path');

const PILL = { width: 300, height: 112 };
const SMALLEST = { width: 596, height: 400 };
let card, pill;
let wanted = { width: 900, height: 680 }; // the size the reader chose, which a small screen may not have room for
const views = new Map(); // window -> { id, image, area } of the screen behind it

function open(options, page) {
  const win = new BrowserWindow({
    show: false, frame: false, transparent: true, hasShadow: false, alwaysOnTop: true, skipTaskbar: true,
    resizable: false, maximizable: false, fullscreenable: false, ...options,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, backgroundThrottling: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('move', () => place(win));
  return win.loadFile(path.join(__dirname, 'ui', page)).then(() => win);
}

async function create() {
  // Only the pill may use the microphone. Nothing else is ever granted.
  const allowed = (contents, permission) => permission === 'media' && contents === pill?.webContents;
  session.defaultSession.setPermissionRequestHandler((contents, permission, done) => done(allowed(contents, permission)));
  session.defaultSession.setPermissionCheckHandler(allowed);

  card = await open({ ...wanted, title: 'Margin' }, 'card.html');
  pill = await open({ ...PILL, focusable: false, title: 'Margin voice' }, 'pill.html');
  pill.setAlwaysOnTop(true, 'screen-saver');
}

const send = (win, type, data = {}) => win.webContents.send('event', { type, ...data });
const displayNow = () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
const clamp = (v, min, max) => Math.round(Math.max(min, Math.min(v, Math.max(min, max))));

// ---------- glass ----------

// A small picture is enough, because the glass blurs it. It stays in memory and is replaced by the next one.
async function picture({ id, bounds }) {
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: Math.round(bounds.width / 2), height: Math.round(bounds.height / 2) },
  });
  const source = sources.find((s) => s.display_id === String(id)) ?? (sources.length === 1 ? sources[0] : null);
  return source && !source.thumbnail.isEmpty() ? `data:image/jpeg;base64,${source.thumbnail.toJPEG(82).toString('base64')}` : null;
}

// Call before showing a window. Without glass, or if the picture fails or is slow, the windows are plain dark.
async function look(glass, moveCard = false) {
  const display = displayNow();
  let view = card.isVisible() && views.get(card);
  if (view?.id !== display.id) {
    if (moveCard) card.hide(); // or the picture would show the card inside itself
    // On macOS a picture of the screen needs a scary permission, so it stays plain there.
    const image = glass && process.platform !== 'darwin'
      ? await Promise.race([picture(display).catch(() => null), new Promise((r) => { setTimeout(r, 600, null); })])
      : null;
    view = { id: display.id, image, area: display.bounds };
  }
  for (const win of [card, pill].filter((w) => !w.isVisible())) {
    views.set(win, view);
    send(win, 'behind', { image: view.image, width: view.area.width, height: view.area.height });
    place(win);
  }
}

function clearGlass() {
  views.clear();
  for (const win of [card, pill]) send(win, 'behind', { image: null });
}

// Tells a window which part of the picture is behind it, so the glass moves over the screen as you drag it.
function place(win) {
  const view = views.get(win);
  if (!view) return;
  const { x, y } = win.getBounds();
  send(win, 'place', { x: x - view.area.x, y: y - view.area.y });
}

function appear(win, show) {
  const arriving = !win.isVisible();
  place(win);
  show();
  if (arriving) send(win, 'arrive');
}

// ---------- showing and moving ----------

const fitting = (area) => ({ width: Math.min(wanted.width, area.width), height: Math.min(wanted.height, area.height) });

// Beside the cursor, on whichever side has room, without taking focus from the editor.
function showCard() {
  const cursor = screen.getCursorScreenPoint();
  const area = displayNow().workArea;
  const { width, height } = fitting(area);
  const right = cursor.x + 12;
  const x = right + width <= area.x + area.width ? right : cursor.x - width - 12;
  card.setBounds({
    x: clamp(x, area.x, area.x + area.width - width),
    y: clamp(cursor.y - 106, area.y, area.y + area.height - height),
    width, height,
  });
  appear(card, () => card.showInactive());
}

async function focusCard(glass) {
  if (!card.isVisible()) {
    await look(glass);
    const area = displayNow().workArea;
    const { width, height } = fitting(area);
    card.setBounds({ x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2), width, height });
  }
  appear(card, () => card.show());
}

function showPill() {
  const area = displayNow().workArea;
  pill.setBounds({ x: Math.round(area.x + (area.width - PILL.width) / 2), y: area.y + area.height - PILL.height - 4, ...PILL });
  appear(pill, () => pill.showInactive());
}

// See-through windows have no system edge to pull, so the card has its own corner grip.
function resizeCard({ width, height }) {
  const { x, y } = card.getBounds();
  const area = screen.getDisplayMatching(card.getBounds()).workArea;
  wanted = {
    width: clamp(width, SMALLEST.width, area.x + area.width - x),
    height: clamp(height, SMALLEST.height, area.y + area.height - y),
  };
  card.setBounds({ x, y, ...wanted });
}

module.exports = {
  create, look, clearGlass, showCard, focusCard, showPill, resizeCard,
  hideCard: () => card.hide(),
  hidePill: () => pill.hide(),
  cardVisible: () => card.isVisible(),
  card: () => card,
  toCard: (type, data) => send(card, type, data),
  toPill: (type, data) => send(pill, type, data),
};
