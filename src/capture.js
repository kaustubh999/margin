// Gets the code selected in whatever app is in front.
const { clipboard } = require('electron');
const { spawn } = require('node:child_process');
const readline = require('node:readline');
const path = require('node:path');

const NOTHING = { text: '', title: '' };
let helper;

function start() {
  if (process.platform !== 'win32') return;
  const powershell = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const script = path.join(__dirname, 'capture.ps1').replace('app.asar', 'app.asar.unpacked'); // PowerShell cannot read inside the app bundle
  helper = spawn(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true });
  helper.lines = readline.createInterface({ input: helper.stdout });
  helper.stdin.on('error', () => {}); // it can exit between our check and our write
  helper.on('error', () => { helper = null; });
  helper.on('exit', () => { helper = null; });
}

async function selection() {
  if (process.platform === 'linux') return { text: await clipboard.selection.readText(), title: '' };
  if (!helper) return NOTHING; // macOS needs an accessibility permission, so it uses the clipboard button
  const reply = await new Promise((resolve) => {
    const timer = setTimeout(() => { helper?.lines.off('line', done); resolve(null); }, 4000);
    const done = (line) => { clearTimeout(timer); resolve(line); };
    helper.lines.once('line', done);
    helper.stdin.write('\n');
  });
  if (!reply) return NOTHING;
  const [copied, title] = reply.split('\t');
  return { text: copied === '1' ? await clipboard.readText() : '', title };
}

const stop = () => helper?.kill();

module.exports = { start, stop, selection };
