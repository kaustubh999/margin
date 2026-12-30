const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { scan, locate, references, search, brief } = require('../src/project');
const { chat, transcribe, objects } = require('../src/ai');

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'margin-'));
fs.cpSync(path.join(__dirname, 'sample'), folder, { recursive: true });
fs.writeFileSync(path.join(folder, '.env'), 'API_KEY=do-not-read');
fs.mkdirSync(path.join(folder, 'node_modules'));
fs.writeFileSync(path.join(folder, 'node_modules/lib.js'), 'function add_tax() {}');
test.after(() => fs.rmSync(folder, { recursive: true }));

const sample = scan(folder);
const LOOP = 'def cart_total(items):\n    total = 0\n    for item in items:';

function serve(handler) {
  const server = http.createServer(handler).listen(0);
  return { url: `http://localhost:${server.address().port}`, close: () => server.close() };
}

test('scan reads code and readme, never .env or installed packages', async () => {
  const p = await sample;
  assert.deepEqual([...p.files.keys()], ['main.py', 'shop/cart.py', 'shop/tax.py']);
  assert.match(brief(p), /Tiny shop/);
  assert.doesNotMatch(brief(p), /do-not-read/);
});

test('locate finds file and line, and uses the window title to settle ties', async () => {
  const p = await sample;
  assert.deepEqual(locate(p, LOOP).pick, { file: 'shop/cart.py', line: 4 });
  assert.equal(locate(p, 'items').pick, null);
  assert.equal(locate(p, 'items', 'cart.py - sample - Visual Studio Code').pick.file, 'shop/cart.py');
  assert.deepEqual(locate(p, 'not in here'), { pick: null, count: 0 });
});

test('references link both ways', async () => {
  const p = await sample;
  const short = (r) => `${r.name} ${r.kind} ${r.file}:${r.line}`;
  const fn = 'def cart_total(items):\n    total = 0\n    for item in items:\n        total += item["price"] * item["qty"]\n    return add_tax(total)';
  const refs = references(p, fn, locate(p, fn).pick).map(short);
  assert.ok(refs.includes('add_tax defined shop/tax.py:4'), refs.join());
  assert.ok(refs.includes('cart_total used main.py:7'), refs.join());
  assert.ok(!refs.some((r) => r.includes('shop/cart.py')), refs.join());
});

test('objects survives fences, prose, split chunks, pretty printing and bad JSON', () => {
  const got = [];
  const push = objects((o) => got.push(o));
  const text = 'Sure {ok}!\n```json\n{"t":"summary","text":"a } \\" b"}\n{"t": bad}\n{\n "t":"flow",\n "steps":[{"name":"x"}]\n}\n```';
  for (const ch of text) push(ch);
  assert.deepEqual(got, [{ t: 'summary', text: 'a } " b' }, { t: 'flow', steps: [{ name: 'x' }] }]);
});

test('search brings back the part of the project a question is about', async () => {
  const found = search(await sample, 'How is the tax calculated?');
  assert.equal(found[0].file, 'shop/tax.py');
  assert.match(found[0].text, /^1\| TAX_RATE/);
  assert.deepEqual(search(await sample, 'what does this do'), []);
});

test('search shows the right stretch of a long file', () => {
  const text = `${'x = 1\n'.repeat(500)}def refund_order():\n    pass\n${'y = 2\n'.repeat(500)}`;
  const [hit] = search({ files: new Map([['a.py', text]]) }, 'where do refunds happen');
  assert.match(hit.text, /^501\| def refund_order/m);
});

test('chat streams text, survives split letters, and explains errors', async () => {
  const reply = Buffer.from('data: {"choices":[{"delta":{"content":"h\u00e9y"}}]}\r\n\r\ndata: [DONE]\n\n');
  const cut = reply.indexOf(0xc3) + 1; // in the middle of the é
  let status = 200;
  const server = serve((req, res) => {
    if (status !== 200) { res.writeHead(status); return res.end('{"error":{"message":"raw detail"}}'); }
    res.write(': OPENROUTER PROCESSING\n\n');
    res.write(reply.subarray(0, cut));
    setTimeout(() => res.end(reply.subarray(cut)), 20);
  });
  const config = { baseUrl: `${server.url}/`, model: 'm', key: 'secret' };
  let seen = '';
  assert.equal(await chat(config, [], (t) => { seen += t; }), 'h\u00e9y');
  assert.equal(seen, 'h\u00e9y');
  for (const [code, says] of [[401, /not accepted/], [402, /credit/], [429, /Too many requests/], [500, /raw detail/]]) {
    status = code;
    await assert.rejects(chat(config, [], () => {}), says);
  }
  server.close();
  await assert.rejects(chat({ ...config, baseUrl: 'http://localhost:9' }, [], () => {}), /Could not reach localhost:9/);
});

test('the key is never sent over plain http', async () => {
  let sent;
  const server = serve((req, res) => { sent = req.headers; res.end('{"text":" hello "}'); });
  assert.equal(await transcribe({ baseUrl: server.url, voiceUrl: '', voiceModel: 'w', key: 'secret' }, new ArrayBuffer(8)), 'hello');
  assert.equal(sent.authorization, undefined);
  assert.match(sent['content-type'], /multipart\/form-data/);
  server.close();
});
