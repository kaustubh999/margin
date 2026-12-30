// The two windows: a card with the answer, and a small pill that shows Margin is listening.
const { BrowserWindow, screen, session } = require('electron');
const path = require('node:path');

const PILL = { width: 250, height: 56 };
let card, pill;

function open(options, page) {
  const win = new BrowserWindow({
    show: false, frame: false, alwaysOnTop: true, skipTaskbar: true, ...options,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  return win.loadFile(path.join(__dirname, 'ui', page)).then(() => win);
}

async function create() {
  // Only the pill may use the microphone. Nothing else is ever granted.
  const allowed = (contents, permission) => permission === 'media' && contents === pill?.webContents;
  session.defaultSession.setPermissionRequestHandler((contents, permission, done) => done(allowed(contents, permission)));
  session.defaultSession.setPermissionCheckHandler(allowed);

  card = await open({ width: 880, height: 640, minWidth: 560, minHeight: 340, backgroundColor: '#e4efe9', title: 'Margin' }, 'card.html');
  pill = await open({ ...PILL, transparent: true, resizable: false, focusable: false, hasShadow: false, title: 'Margin voice' }, 'pill.html');
  pill.setAlwaysOnTop(true, 'screen-saver');
}

const areaNow = () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
const clamp = (v, min, max) => Math.round(Math.max(min, Math.min(v, Math.max(min, max))));

// Beside the cursor, on whichever side has room, without taking focus from the editor.
function showCard() {
  const cursor = screen.getCursorScreenPoint();
  const area = areaNow();
  const { width, height } = card.getBounds();
  const right = cursor.x + 28;
  const x = right + width <= area.x + area.width ? right : cursor.x - width - 28;
  card.setBounds({
    x: clamp(x, area.x, area.x + area.width - width),
    y: clamp(cursor.y - 90, area.y, area.y + area.height - height),
    width, height,
  });
  card.showInactive();
}

function focusCard() {
  if (!card.isVisible()) card.center();
  card.show();
}

function showPill() {
  const area = areaNow();
  pill.setBounds({ x: Math.round(area.x + (area.width - PILL.width) / 2), y: area.y + area.height - PILL.height - 24, ...PILL });
  pill.showInactive();
}

module.exports = {
  create, showCard, focusCard, showPill,
  hideCard: () => card.hide(),
  hidePill: () => pill.hide(),
  cardVisible: () => card.isVisible(),
  card: () => card,
  toCard: (type, data = {}) => card.webContents.send('event', { type, ...data }),
  toPill: (type, data = {}) => pill.webContents.send('event', { type, ...data }),
};
