// Runs the real app against a stand-in AI service, with real hotkeys and a pretend microphone.
// On Windows it also copies a real selection out of Notepad. Usage: npm run test:app
const assert = require('node:assert');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const root = path.join(__dirname, '..');
const windows = process.platform === 'win32';
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'margin-app-'));
const shots = process.env.SHOTS;
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const step = (name) => console.log(`ok  ${name}`);

const NOTES = [
  { t: 'summary', text: 'Adds up the price of everything in the cart, then hands the total to the tax function.' },
  { t: 'note', from: 1, to: 1, label: 'Function definition', what: 'def creates a function: a named block of code you can run later. This one is called cart_total and it receives a list named items.', why: 'main.py calls it to get the final bill.' },
  { t: 'note', from: 2, to: 2, label: 'Variable', what: 'total is a name that holds a number. It starts at 0 because nothing has been added yet.' },
  { t: 'note', from: 3, to: 5, label: 'For loop', what: 'Goes through the cart one item at a time, multiplies price by qty, and adds the result to total.' },
  { t: 'note', from: 5, to: 5, label: 'Return and function call', what: 'Sends `total` to add_tax, then gives back whatever add_tax answers.', why: 'add_tax lives in shop/tax.py and adds 18% tax.' },
  { t: 'flow', steps: [{ name: 'main.py', note: 'has the items' }, { name: 'cart_total', note: 'adds them up', here: true }, { name: 'add_tax', note: 'adds 18%' }, { name: 'Printed bill' }] },
];
const PLACES = [
  { t: 'summary', text: 'The bill is worked out in two steps: cart_total adds up the items, then add_tax adds 18%.' },
  { t: 'file', path: 'shop/cart.py', line: 4, note: 'cart_total loops over the items and adds up price times quantity.' },
  { t: 'file', path: 'made/up.py', line: 1, note: 'This file does not exist.' },
  { t: 'file', path: 'shop/tax.py', line: 9999, note: 'add_tax multiplies by TAX_RATE and rounds to two decimals.' },
  { t: 'flow', steps: [{ name: 'items', note: 'a list in main.py' }, { name: 'cart_total', note: 'adds up' }, { name: 'add_tax', note: 'adds 18%' }] },
];
const MORE = 'Because `total` must exist before the loop can add to it.\n```python\ntotal = 0\n```\n<img src=x onerror=alert(1)>';

const calls = [];
let spoken = 'How is the bill worked out?';
let failWith = 0;
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const body = Buffer.concat(chunks);
    if (failWith) { res.writeHead(failWith); return res.end('{"error":{"message":"free-models-per-day"}}'); }
    if (req.url.endsWith('/audio/transcriptions')) { calls.push({ audio: body }); return res.end(JSON.stringify({ text: spoken })); }
    const { messages } = JSON.parse(body);
    calls.push({ messages });
    const lines = messages.length > 2 ? MORE : (messages[0].content.startsWith('You write margin notes') ? NOTES : PLACES).map((o) => JSON.stringify(o)).join('\n');
    for (let i = 0; i < lines.length; i += 40) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: lines.slice(i, i + 40) } }] })}\n\n`);
      await pause(10);
    }
    res.end('data: [DONE]\n\n');
  });
}).listen(0);

// One second of tone, then silence: enough for the pill to hear speech end.
function microphone() {
  const rate = 16_000;
  const wav = Buffer.alloc(44 + rate * 2 * 12);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < rate; i++) wav.writeInt16LE(Math.sin(i / 8) * 12_000, 44 + i * 2);
  const file = path.join(temp, 'mic.wav');
  fs.writeFileSync(file, wav);
  return file;
}

const powershell = (script) => execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8' });
const sendKeys = (keys) => powershell(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${keys}')`);
const press = (name) => (windows
  ? sendKeys({ explain: '^+q', ask: '^+ ', escape: '{ESC}' }[name])
  : execFileSync('xdotool', ['key', { explain: 'ctrl+shift+q', ask: 'ctrl+shift+space', escape: 'Escape' }[name]]));

// Key down for 0.9 seconds with the repeats a real keyboard sends, then up.
const holdExplain = () => (windows
  ? powershell(`Add-Type -Namespace T -Name K -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);'
      $up = [UIntPtr]::Zero
      foreach ($k in 17, 16, 81) { [T.K]::keybd_event($k, 0, 0, $up) }
      Start-Sleep -Milliseconds 500
      1..10 | ForEach-Object { [T.K]::keybd_event(81, 0, 0, $up); Start-Sleep -Milliseconds 40 }
      foreach ($k in 81, 16, 17) { [T.K]::keybd_event($k, 0, 2, $up) }`)
  : execFileSync('xdotool', ['keydown', 'ctrl', 'keydown', 'shift', 'keydown', 'q', 'sleep', '0.9', 'keyup', 'q', 'keyup', 'shift', 'keyup', 'ctrl']));

async function main() {
  const app = await _electron.launch({
    args: [...(windows ? [] : ['--no-sandbox']), `--user-data-dir=${path.join(temp, 'data')}`,
      '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${microphone()}`, root],
  });
  await app.firstWindow();
  while (app.windows().length < 2) await pause(50);
  const card = app.windows().find((w) => w.url().endsWith('card.html'));
  const pill = app.windows().find((w) => w.url().endsWith('pill.html'));
  const problems = [];
  for (const page of [card, pill]) {
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  }
  card.setDefaultTimeout(15_000);
  const shot = (name, page = card) => shots && page.screenshot({ path: path.join(shots, `${name}.png`), omitBackground: true });
  const visible = (page) => app.evaluate(({ BrowserWindow }, title) => BrowserWindow.getAllWindows().find((w) => w.webContents.getTitle() === title).isVisible(), page === card ? 'Margin' : 'Margin voice');
  const finished = () => card.waitForSelector('#copy:not([hidden])');
  const status = (text) => card.waitForFunction((t) => document.getElementById('status').textContent.includes(t), text);

  // First run
  await card.waitForSelector('#settings:not([hidden])');
  await shot('settings');
  await card.fill('[name=explainKey]', 'Nope+Q');
  await card.click('#settings .primary');
  await card.waitForFunction(() => document.getElementById('settings-error').textContent.includes('Write hotkeys like'));
  await card.fill('[name=explainKey]', 'Control+Shift+Q');
  await card.click('details summary');
  await card.fill('[name=baseUrl]', `http://localhost:${server.address().port}/v1`);
  await app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ filePaths: [folder] }); }, path.join(__dirname, 'sample'));
  await card.click('#pick');
  await card.waitForFunction(() => document.querySelector('[name=project]').value);
  await card.click('#settings .primary');
  await card.waitForSelector('#home:not([hidden])');
  await shot('home');
  step('first run asks for settings, rejects a bad hotkey, saves');

  // A selection in another app
  const code = fs.readFileSync(path.join(__dirname, 'sample/shop/cart.py'), 'utf8').replace(/\r\n/g, '\n').split('\n').slice(3, 8).join('\n').slice(1, -2); // a sloppy drag
  let editor;
  await card.click('#hide');
  if (windows) {
    const file = path.join(temp, 'snippet.txt');
    fs.writeFileSync(file, code.replace(/\n/g, '\r\n'));
    editor = spawn('notepad.exe', [file]);
    await pause(4000);
    powershell("(New-Object -ComObject WScript.Shell).AppActivate('snippet') | Out-Null");
    await pause(500);
    sendKeys('^a');
  } else {
    await app.evaluate(({ clipboard }, text) => clipboard.selection.writeText(text), code);
  }
  await pause(300);
  press('explain');
  await finished();
  assert.equal(await card.textContent('#title'), 'shop/cart.py');
  assert.equal(await card.locator('.note').count(), 4);
  assert.deepEqual(await card.locator('.code .noted i').allTextContents(), ['4', '5', '6', '7', '8'], 'the reader sees the real line numbers');
  assert.match(calls.at(-1).messages[1].content, /1\| def cart_total[^]*return add_tax\(total\)/, 'cut-off lines are completed');
  assert.match(calls.at(-1).messages[1].content, /add_tax defined in shop\/tax\.py:4/);
  assert.equal(await visible(card), true);
  await pause(700);
  await shot('notes');
  step(`hotkey explains the selection${windows ? ' copied from Notepad' : ''}`);

  const size = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getTitle() === 'Margin').getSize());
  const [width, height] = await size();
  const grip = await card.locator('#grip').boundingBox();
  await card.mouse.move(grip.x + 10, grip.y + 10);
  await card.mouse.down();
  await card.mouse.move(grip.x - 50, grip.y - 30, { steps: 4 });
  await card.mouse.up();
  await pause(300);
  const [narrower, shorter] = await size();
  assert.ok(narrower < width && shorter < height, `${width}x${height} became ${narrower}x${shorter}`);
  assert.match(await card.evaluate(() => document.querySelector('.glass').style.getPropertyValue('--picture')), /^url\("?data:image\/jpeg/);
  step('the glass shows the screen behind it, and the corner grip resizes the card');

  // Settings and back must not lose the notes
  await card.click('#show-settings');
  await card.click('#show-settings');
  assert.equal(await card.locator('.note').count(), 4);
  await finished();

  // Again, held down like a real key: one more request, not many
  const sent = calls.length;
  await pause(1200);
  holdExplain();
  await pause(1500);
  await finished();
  assert.equal(calls.length, sent + 1);
  step('a held hotkey asks only once');

  for (let i = 1; i <= 8; i++) {
    await pause(1200);
    press('explain');
    for (let t = 0; t < 100 && calls.length < sent + 1 + i; t++) await pause(50);
    assert.equal(calls.length, sent + 1 + i, `capture ${i} of 8: ${await card.textContent('#status')}`);
    await finished();
  }
  step('eight captures in a row all work');

  await card.fill('#question', 'Why start at 0?');
  await card.keyboard.press('Enter');
  await card.waitForFunction(() => document.querySelector('.answer pre'));
  await finished();
  assert.equal(await card.locator('img').count(), 0);
  await shot('follow-up');
  step('follow-up question, with HTML from the model shown as text');

  await card.click('#copy');
  await status('Copied');
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
  for (const part of ['# shop/cart.py', '**For loop**', 'Why start at 0?', 'main.py → cart_total']) assert.ok(copied.includes(part), `${part} missing in:\n${copied}`);
  step('copy notes as Markdown');

  await app.evaluate(({ shell }) => { global.opened = []; shell.openExternal = async (url) => { global.opened.push(url); }; });
  await card.locator('#refs .link').first().click();
  await pause(100);
  assert.match((await app.evaluate(() => global.opened))[0], /^vscode:\/\/file\/.*shop\/tax\.py:4$/);
  step('linked code opens in VS Code');

  // Voice, with nothing selected
  if (windows) { editor.kill(); await pause(500); } else await app.evaluate(({ clipboard }) => clipboard.selection.writeText(' '));
  await card.click('#hide');
  press('ask');
  await pill.waitForFunction(() => document.getElementById('text').textContent === 'Listening…');
  await pause(300);
  assert.equal(await visible(pill), true);
  await shot('listening', pill);
  await card.waitForFunction((q) => document.getElementById('asked').textContent === q, spoken);
  await finished();
  const { audio } = calls.findLast((c) => c.audio);
  const wavAt = audio.indexOf('RIFF');
  assert.ok(wavAt > 0 && audio.readUInt32LE(wavAt + 24) === 16_000 && audio.length > 30_000, 'a real 16 kHz recording was sent');
  assert.equal(await card.textContent('#asked'), spoken);
  assert.deepEqual(await card.locator('#files .link').allTextContents(), ['shop/cart.py:4', 'shop/tax.py'], 'made-up files and lines are dropped');
  assert.equal(await visible(pill), false);
  await shot('project-question');
  step('voice question about the project, stopped by silence');

  await pause(500);
  press('ask');
  await pill.waitForFunction(() => document.getElementById('text').textContent === 'Listening…');
  press('escape');
  await pause(400);
  assert.equal(await visible(pill), false);
  step('Escape cancels listening');

  await card.click('#tour');
  await status('Reading');
  await finished();
  await shot('tour');
  step('project tour');

  failWith = 429;
  await card.fill('#question', 'again?');
  await card.keyboard.press('Enter');
  await status('Too many requests');
  failWith = 0;
  await card.waitForFunction(() => !document.getElementById('ask').inert);
  await card.fill('#question', 'and now?');
  await card.keyboard.press('Enter');
  await finished();
  step('recovers after a rate limit');

  assert.deepEqual(problems, []);
  await app.close();
}

main().then(() => 0, (err) => { console.error(err); return 1; }).then((exit) => {
  try { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Windows can hold on to files for a moment after an app closes */ }
  process.exit(exit);
});
