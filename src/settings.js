// Settings on disk. The API key is encrypted with the system's own key store.
const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = {
  project: '',
  baseUrl: 'https://openrouter.ai/api/v1',
  model: 'openrouter/free',
  voiceUrl: '', // empty: same service as baseUrl
  voiceModel: 'openai/whisper-large-v3-turbo',
  explainKey: 'Control+Shift+Q',
  askKey: 'Control+Shift+Space',
  speak: false,
  glass: true,
  key: '',
};

// Electron accepts nonsense like "Foo+Q" and would then take over the Q key.
const HOTKEY = /^(?=.*(control|ctrl|alt|super)\+)((control|ctrl|alt|shift|super)\+)+([a-z0-9]|f\d{1,2}|space)$/i;

let file;
let current = { ...DEFAULTS };

function load() {
  file = path.join(app.getPath('userData'), 'settings.json');
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const name of Object.keys(DEFAULTS)) if (typeof saved[name] === typeof DEFAULTS[name]) current[name] = saved[name];
  } catch { /* first run, or an unreadable file: start from the defaults */ }
}

function key() {
  if (process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY;
  if (!current.key) return '';
  try { return safeStorage.decryptString(Buffer.from(current.key, 'base64')); } catch { return ''; }
}

// A plain http address is a model on this computer or the home network, which needs no key.
const ready = () => Boolean(key()) || current.baseUrl.startsWith('http:');

// What the page may see: everything except the key itself.
const visible = () => ({ ...current, key: undefined, hasKey: Boolean(key()), ready: ready() });

function check({ key: newKey, ...changes }) {
  const next = { ...current };
  for (const name of Object.keys(DEFAULTS)) if (typeof changes[name] === typeof DEFAULTS[name]) next[name] = changes[name];
  for (const url of [next.baseUrl, next.voiceUrl]) {
    if (url && !/^https?:$/.test(URL.canParse(url) ? new URL(url).protocol : '')) throw new Error(`${url} is not a web address. It should start with https:// or http://.`);
  }
  const [chat, voice] = [next.baseUrl, next.voiceUrl].map((url) => url.startsWith('https:') && new URL(url).host);
  if (chat && voice && chat !== voice) throw new Error('The speech address must be the same service as the API address, because they share your key. A local http:// address also works.');
  if (!HOTKEY.test(next.explainKey) || !HOTKEY.test(next.askKey)) throw new Error('Write hotkeys like Control+Shift+Q.');
  if (next.explainKey.toLowerCase() === next.askKey.toLowerCase()) throw new Error('The two hotkeys must be different.');
  if (newKey?.trim()) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('This computer has no secure place for the key. Set the OPENROUTER_API_KEY environment variable instead.');
    next.key = safeStorage.encryptString(newKey.trim()).toString('base64');
  }
  return next;
}

function store(next) {
  current = next;
  fs.writeFileSync(file, JSON.stringify(current, null, 2));
}

module.exports = { load, check, store, ready, visible, key, get: () => current };
