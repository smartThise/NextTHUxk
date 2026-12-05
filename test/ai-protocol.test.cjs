'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadAiModule() {
  const code = fs.readFileSync(path.resolve(__dirname, '../src/ai.js'), 'utf8');
  const ctx = { NX: {}, URL, console };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return ctx.NX;
}

test('resolveAiEndpoint handles auto completion across all 3 protocols without duplicate suffixes', () => {
  const NX = loadAiModule();

  // chat_completions
  assert.equal(NX.resolveAiEndpoint('https://api.openai.com', 'chat_completions', 'auto'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(NX.resolveAiEndpoint('https://api.openai.com/v1/', 'chat_completions', 'auto'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(NX.resolveAiEndpoint('https://open.bigmodel.cn/api/paas/v4', 'chat_completions', 'auto'), 'https://open.bigmodel.cn/api/paas/v4/chat/completions');
  assert.equal(NX.resolveAiEndpoint('https://api.openai.com/v1/chat/completions', 'chat_completions', 'auto'), 'https://api.openai.com/v1/chat/completions');

  // responses
  assert.equal(NX.resolveAiEndpoint('https://api.openai.com', 'responses', 'auto'), 'https://api.openai.com/v1/responses');
  assert.equal(NX.resolveAiEndpoint('https://api.openai.com/v1', 'responses', 'auto'), 'https://api.openai.com/v1/responses');
  assert.equal(NX.resolveAiEndpoint('https://api.openai.com/v1/responses', 'responses', 'auto'), 'https://api.openai.com/v1/responses');

  // anthropic_messages
  assert.equal(NX.resolveAiEndpoint('https://api.anthropic.com', 'anthropic_messages', 'auto'), 'https://api.anthropic.com/v1/messages');
  assert.equal(NX.resolveAiEndpoint('https://api.anthropic.com/v1', 'anthropic_messages', 'auto'), 'https://api.anthropic.com/v1/messages');
  assert.equal(NX.resolveAiEndpoint('https://proxy.example.com/anthropic', 'anthropic_messages', 'auto'), 'https://proxy.example.com/anthropic/v1/messages');
  assert.equal(NX.resolveAiEndpoint('https://api.anthropic.com/v1/messages', 'anthropic_messages', 'auto'), 'https://api.anthropic.com/v1/messages');
});

test('resolveAiEndpoint preserves arbitrary full URL verbatim in exact mode', () => {
  const NX = loadAiModule();
  const azureUrl = 'https://myres.openai.azure.com/openai/deployments/gpt-4o/chat/completions?api-version=2024-10-21';
  const customResp = 'https://gw.example.com/custom/v2/responses?tenant=thu&trace=1';
  const customAnth = 'https://gw.example.com/claude/special/messages?beta=true';

  assert.equal(NX.resolveAiEndpoint(azureUrl, 'chat_completions', 'exact'), azureUrl);
  assert.equal(NX.resolveAiEndpoint(customResp, 'responses', 'exact'), customResp);
  assert.equal(NX.resolveAiEndpoint(customAnth, 'anthropic_messages', 'exact'), customAnth);
});

test('buildAiRequest formats headers and payloads accurately for all 3 protocols', () => {
  const NX = loadAiModule();

  const reqChat = NX.buildAiRequest({
    api: 'https://api.openai.com/v1',
    format: 'chat_completions',
    urlMode: 'auto',
    model: 'gpt-4o-mini',
    token: 'sk-test',
    systemPrompt: 'SYS',
    userPrompt: 'USR',
  });
  assert.equal(reqChat.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(reqChat.init.headers.Authorization, 'Bearer sk-test');
  const chatBody = JSON.parse(reqChat.init.body);
  assert.deepEqual(chatBody.messages, [{ role: 'system', content: 'SYS' }, { role: 'user', content: 'USR' }]);

  const reqResp = NX.buildAiRequest({
    api: 'https://api.openai.com/v1',
    format: 'responses',
    urlMode: 'auto',
    model: 'gpt-5-mini',
    token: 'sk-test',
    systemPrompt: 'SYS',
    userPrompt: 'USR',
  });
  assert.equal(reqResp.url, 'https://api.openai.com/v1/responses');
  assert.equal(reqResp.init.headers.Authorization, 'Bearer sk-test');
  const respBody = JSON.parse(reqResp.init.body);
  assert.equal(respBody.instructions, 'SYS');
  assert.equal(respBody.input, 'USR');

  const reqAnth = NX.buildAiRequest({
    api: 'https://api.anthropic.com',
    format: 'anthropic_messages',
    urlMode: 'auto',
    model: 'claude-sonnet-4-5',
    token: 'sk-ant-test',
    systemPrompt: 'SYS',
    userPrompt: 'USR',
  });
  assert.equal(reqAnth.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(reqAnth.init.headers['x-api-key'], 'sk-ant-test');
  assert.equal(reqAnth.init.headers['anthropic-version'], '2023-06-01');
  assert.equal(reqAnth.init.headers['anthropic-dangerous-direct-browser-access'], 'true');
  const anthBody = JSON.parse(reqAnth.init.body);
  assert.equal(anthBody.system, 'SYS');
  assert.equal(anthBody.max_tokens, 4096);
  assert.deepEqual(anthBody.messages, [{ role: 'user', content: 'USR' }]);
});

test('extractAiText and parseAiJson support all 3 response envelopes and fenced JSON', () => {
  const NX = loadAiModule();

  assert.equal(
    NX.extractAiText({ choices: [{ message: { content: '{"ok":1}' } }] }, 'chat_completions'),
    '{"ok":1}',
  );
  assert.equal(
    NX.extractAiText({ output_text: '{"ok":2}' }, 'responses'),
    '{"ok":2}',
  );
  assert.equal(
    NX.extractAiText({ output: [{ type: 'message', content: [{ type: 'output_text', text: '{"ok":3}' }] }] }, 'responses'),
    '{"ok":3}',
  );
  assert.equal(
    NX.extractAiText({ content: [{ type: 'thinking', thinking: '...' }, { type: 'text', text: '{"ok":4}' }] }, 'anthropic_messages'),
    '{"ok":4}',
  );

  assert.equal(
    JSON.stringify(NX.parseAiJson('好的，以下是结果：\n```json\n{"courses":[],"summary":"ok"}\n```')),
    JSON.stringify({ courses: [], summary: 'ok' }),
  );
});
