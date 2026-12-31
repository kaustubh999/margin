// How well does a real model write notes? Uses Margin's own prompts and parser.
// Usage: node test/models.js http://localhost:11434/v1 gemma3:4b   (OPENROUTER_API_KEY is used for https)
// On your own code: ... gemma3:4b <project folder> <file> <first line> <last line> [question about the project]
const path = require('node:path');
const { realPath, scan, locate, references, around, search, brief } = require('../src/project');
const { roomFor, chat, objects, explainMessages, projectMessages, tourMessages } = require('../src/ai');

const [baseUrl, model, folder, file, first, last, asked] = process.argv.slice(2);
const service = { baseUrl, model, key: process.env.OPENROUTER_API_KEY };
const room = roomFor(baseUrl);

async function ask(messages) {
  const began = Date.now();
  const items = [];
  let first = 0;
  const reply = await chat(service, messages, objects((item) => { first ||= Date.now() - began; items.push(item); }));
  const seconds = (ms) => (ms / 1000).toFixed(1);
  return { reply, items, time: `first item ${seconds(first)}s, all ${seconds(Date.now() - began)}s, prompt ${messages.reduce((n, m) => n + m.content.length, 0)} characters` };
}

async function explain(root, file, from, to) {
  const project = await scan(root);
  const lines = project.files.get(file).split('\n').slice(from - 1, to);
  const code = lines.join('\n');
  const here = locate(project, code).pick;
  const { reply, items, time } = await ask(explainMessages({
    lines, here, room, refs: references(project, code, here), brief: brief(project), context: here && around(project, here, lines.length),
  }));
  const notes = items.filter((i) => i.t === 'note');
  const covered = lines.filter((line, i) => line.trim() && notes.some((n) => n.from <= i + 1 && i + 1 <= n.to)).length;
  const flow = items.find((i) => i.t === 'flow');
  console.log(`\n## ${file}:${from}-${to}  (${time})`);
  console.log(`lines with a note: ${covered} of ${lines.filter((l) => l.trim()).length}, summary: ${items.some((i) => i.t === 'summary') ? 'yes' : 'NO'}, flow: ${flow ? `${flow.steps?.length} steps, ${flow.steps?.filter((s) => s.here).length} here` : 'none'}`);
  for (const i of items) console.log(`  ${JSON.stringify(i)}`);
  if (!items.length) console.log(reply);
}

async function question(root, text) {
  const project = await scan(root);
  const { reply, items, time } = await ask(text ? projectMessages(text, brief(project), search(project, text), '', room) : tourMessages(project, brief(project), room));
  const files = items.filter((i) => i.t === 'file');
  console.log(`\n## ${text ?? 'tour'}  (${time})`);
  console.log(`files named: ${files.length}, real: ${files.filter((f) => realPath(project, f.path)).length}`);
  for (const i of items) console.log(`  ${JSON.stringify(i)}`);
  if (!items.length) console.log(reply);
}

(async () => {
  console.log(`# ${model}`);
  if (folder) {
    await explain(folder, file, Number(first), Number(last));
    if (asked) await question(folder, asked);
    return;
  }
  const sample = path.join(__dirname, 'sample');
  const margin = path.join(__dirname, '..');
  await explain(sample, 'shop/cart.py', 4, 8);
  await explain(margin, 'src/capture.js', 14, 26);
  await question(sample, 'How is the bill worked out?');
  await question(margin, 'What happens when I hold the hotkey down?');
  await question(sample);
})().catch((err) => { console.error(err); process.exit(1); });
