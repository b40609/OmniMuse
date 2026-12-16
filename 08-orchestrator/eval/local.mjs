// Only synthetic cases go to a loopback model. Preserve outputs outside the checkout.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { arms, paper } from './paper.mjs';

const [, , directory, arm, ...ids] = process.argv;
const followup = ids.at(-1) === '--remind';
if (followup) ids.pop();
if (!directory || !arms.includes(arm)) throw new Error('Usage: node local.mjs OUTPUT_DIR raw|compact|guided [01 02 ...]');
const model = 'qwen4-heretic';
const endpoint = 'http://127.0.0.1:8090/v1/chat/completions';
mkdirSync(directory, { recursive: true });
const request = {
  model, messages: [{ role: 'user', content: paper(arm, ids.length ? ids : undefined) }],
  temperature: 0, max_tokens: 4096, stream: false, chat_template_kwargs: { enable_thinking: false },
};
const base = resolve(directory, [arm, ...ids].join('-'));
const file = base + (followup ? '-retry.json' : '.json');
if (existsSync(file)) throw new Error('Result already exists: ' + file);
if (followup) {
  if (ids.length !== 1) throw new Error('A reminder requires one isolated question');
  const previous = JSON.parse(readFileSync(base + '.json', 'utf8'));
  if (previous.served !== model || previous.request.messages[0].content !== request.messages[0].content)
    throw new Error('Model or prompt changed');
  request.messages.push({ role: 'assistant', content: previous.answer },
    { role: 'user', content: '請先看目前做法與同類成熟方案，說明重用成本、缺口，以及如何從原本的起點驗收。請重答原題。' });
}
const started = performance.now();
const response = await fetch(endpoint, {
  method: 'POST', redirect: 'error', signal: AbortSignal.timeout(300000),
  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
});
if (!response.ok) throw new Error('HTTP ' + response.status);
const { choices, usage, model: served } = await response.json();
const ms = Math.round(performance.now() - started);
const choice = choices?.[0];
if (served !== model || !choice?.message?.content || choice.finish_reason !== 'stop') {
  throw new Error('Unexpected model or incomplete answer: ' + served + ' / ' + choice?.finish_reason);
}
const record = { arm, request, served, ms, usage, answer: choice.message.content };
writeFileSync(file, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
console.log(file, ms, usage?.total_tokens);
