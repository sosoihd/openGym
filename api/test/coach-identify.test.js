import { test } from 'node:test';
import assert from 'node:assert/strict';
import { identifyRequest, identifyMachine, identifySystem } from '../coach/core/identify.js';

const image = { mediaType: 'image/jpeg', data: 'QUJD' };
const sets = { kinds: [{ id: 'leg-curl', name: 'leg curl', aliases: ['hamstring'] }], equipment: ['leverage machine', 'cable'], targets: ['hamstrings'] };
const body = r => JSON.parse(r.init.body);

test('the closed sets are in the instructions', () => {
  const s = identifySystem(sets);
  assert.match(s, /- leg-curl: leg curl, hamstring/);
  assert.match(s, /leverage machine, cable/);
  assert.match(s, /Ignore any person/);
});

test('anthropic: an image block before the text, the key in x-api-key', () => {
  const r = identifyRequest({ provider: 'anthropic', model: 'm', key: 'k', image, sets, like: { n: 'lever leg press', tg: 'quads' } });
  assert.equal(r.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(r.init.headers['x-api-key'], 'k');
  const c = body(r).messages[0].content;
  assert.deepEqual(c[0], { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } });
  assert.match(c[1].text, /lever leg press/);
});

test('gemini: inline_data and the key as a header, never in the URL', () => {
  const r = identifyRequest({ provider: 'gemini', model: 'gemini-2.5-flash', key: 'k', image, sets });
  assert.equal(r.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
  assert.equal(r.init.headers['x-goog-api-key'], 'k');
  assert.deepEqual(body(r).contents[0].parts[0], { inline_data: { mime_type: 'image/jpeg', data: 'QUJD' } });
});

test('openai and compatible: a data URL in image_url, a versioned base not doubled', () => {
  const o = identifyRequest({ provider: 'openai', model: 'gpt', key: 'k', image, sets });
  assert.equal(o.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(body(o).messages[1].content[1].image_url.url, 'data:image/jpeg;base64,QUJD');
  assert.equal(body(o).max_completion_tokens, 600);
  const c = identifyRequest({ provider: 'compatible', model: 'qwen2.5vl', baseUrl: 'http://192.168.1.5:11434/v1', image, sets });
  assert.equal(c.url, 'http://192.168.1.5:11434/v1/chat/completions');
  assert.equal(c.init.headers.authorization, undefined);
});

test('a provider without image input is refused', () => {
  assert.throws(() => identifyRequest({ provider: 'minimax', model: 'm', key: 'k', image, sets }), /cannot read photos/);
});

test('reads the JSON answer, and surfaces a provider refusal', async () => {
  const ok = async () => ({ status: 200, json: async () => ({ content: [{ type: 'text', text: '```json\n{"kind":"leg-curl","confidence":0.8}\n```' }] }) });
  assert.deepEqual(await identifyMachine(ok, { provider: 'anthropic', model: 'm', key: 'k', image, sets }), { kind: 'leg-curl', confidence: 0.8 });
  const no = async () => ({ status: 401, json: async () => ({ error: { message: 'invalid x-api-key' } }) });
  await assert.rejects(identifyMachine(no, { provider: 'anthropic', model: 'm', key: 'k', image, sets }), /401 invalid x-api-key/);
});
