// Gets the code selected in whatever app is in front.
const { clipboard } = require('electron');
const { spawn } = require('node:child_process');
const readline = require('node:readline');
const { setTimeout: sleep } = require('node:timers/promises');
const path = require('node:path');

const NOTHING = { text: '', title: '' };
let helper;
let queue = Promise.resolve();

function start() {
  if (process.platform !== 'win32') return;
  const powershell = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const script = path.join(__dirname, 'capture.ps1').replace('app.asar', 'app.asar.unpacked'); // PowerShell cannot read inside the app bundle
  helper = spawn(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true });
  helper.lines = readline.createInterface({ input: helper.stdout });
  helper.stdin.on('error', () => {}); // it can exit between our check and our write
  const mine = helper;
  const gone = () => { if (helper === mine) helper = null; };
  helper.on('error', gone);
  helper.on('exit', gone);
}

async function copySelection() {
  if (process.platform === 'linux') return { text: await clipboard.selection.readText(), title: '' };
  if (!helper) return NOTHING; // macOS needs an accessibility permission, so it uses the clipboard button
  const before = await clipboard.readText().catch(() => '');
  const reply = await new Promise((resolve) => {
    // Start over after a timeout, or its late answer would be taken for the next one.
    const timer = setTimeout(() => { stop(); start(); resolve(null); }, 4000);
    const done = (line) => { clearTimeout(timer); resolve(line); };
    helper.lines.once('line', done);
    helper.stdin.write('\n');
  });
  if (!reply) return NOTHING;
  const [copied, title] = reply.split('\t');
  let text = '';
  // Right after a copy, Windows or the other app can hold the clipboard for a moment, and it reads as empty.
  for (let tries = 0; copied === '1' && !text && tries < 10; tries++) {
    if (tries) await sleep(40);
    text = await clipboard.readText().catch(() => '');
  }
  if (text && before) await clipboard.writeText(before).catch(() => {}); // give back what was copied earlier
  return { text, title };
}

// One at a time: both hotkeys share the helper.
const selection = () => (queue = queue.then(copySelection, copySelection));

function stop() {
  helper?.kill();
  helper = null;
}

module.exports = { start, stop, selection };
