import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  isValidLlmProviderPreference,
  normalizeLlmProviderPreference,
  resolveProviderChain,
} from './llm-providers';
import {
  buildAsiOneRequestBody,
  buildCodexExecArgs,
  extractJsonBlock,
  loadAsiOneConfig,
  runAsiOne,
  runCodexExec,
  runWithProviderFallback,
  sanitizeSecretError,
} from './server-llm';

test('provider preference validation and normalization', () => {
  assert.equal(isValidLlmProviderPreference('auto'), true);
  assert.equal(isValidLlmProviderPreference('codex'), true);
  assert.equal(isValidLlmProviderPreference('asi-ultra'), true);
  assert.equal(isValidLlmProviderPreference('gemini'), false);
  assert.equal(isValidLlmProviderPreference('unknown'), false);
  assert.equal(normalizeLlmProviderPreference('bogus'), 'auto');
  assert.equal(normalizeLlmProviderPreference(undefined), 'auto');
  assert.equal(normalizeLlmProviderPreference('codex'), 'codex');
});

test('resolveProviderChain keeps Gemini strictly as last resort', () => {
  assert.deepEqual(resolveProviderChain({ preference: 'codex', task: 'chat' }), [
    'codex',
    'asi-ultra',
    'gemini',
  ]);
  assert.deepEqual(resolveProviderChain({ preference: 'asi-ultra', task: 'segment' }), [
    'asi-ultra',
    'codex',
    'gemini',
  ]);
  assert.deepEqual(resolveProviderChain({ preference: 'auto', task: 'chat' }), [
    'asi-ultra',
    'codex',
    'gemini',
  ]);
  assert.deepEqual(resolveProviderChain({ preference: 'auto', task: 'chat', hasSearch: true }), [
    'codex',
    'asi-ultra',
    'gemini',
  ]);
  assert.deepEqual(resolveProviderChain({ preference: 'auto', task: 'segment' }), [
    'codex',
    'asi-ultra',
    'gemini',
  ]);
  assert.deepEqual(resolveProviderChain({ preference: 'auto', task: 'decompose' }), [
    'codex',
    'asi-ultra',
    'gemini',
  ]);
  assert.deepEqual(resolveProviderChain({ preference: 'auto', task: 'agent' }), [
    'codex',
    'asi-ultra',
    'gemini',
  ]);
});

test('buildCodexExecArgs places -- before prompt after greedy -i flags', () => {
  const args = buildCodexExecArgs({
    cwd: '/tmp/work',
    model: 'gpt-6-luna',
    reasoningLevel: 'low',
    enableSearch: true,
    schemaPath: '/tmp/work/schema.json',
    imagePaths: ['/tmp/work/a.png', '/tmp/work/b.jpg'],
    promptArg: '-leading-dash prompt',
  });
  const dashDashIdx = args.indexOf('--');
  assert.ok(dashDashIdx > 0);
  assert.equal(args[dashDashIdx + 1], '-leading-dash prompt');
  assert.ok(args.indexOf('-i') < dashDashIdx);
  assert.ok(args.includes('web_search="live"'));
  assert.ok(args.includes('--output-schema'));
  assert.ok(args.includes('--ignore-user-config'));
  assert.ok(args.includes('--ephemeral'));
  assert.ok(args.includes('read-only'));
});

test('buildAsiOneRequestBody avoids response_format with images and never sends max_reasoning_tokens', () => {
  const visionBody = buildAsiOneRequestBody({
    model: 'asi1-ultra',
    systemInstruction: 'Be concise.',
    prompt: 'Return JSON.',
    images: [{ mimeType: 'image/png', base64: 'AAAA' }],
    reasoningLevel: 'low',
    enableSearch: true,
    stream: false,
    responseFormatJson: true,
  });
  assert.equal('response_format' in visionBody, false);
  assert.equal('max_reasoning_tokens' in visionBody, false);
  assert.equal('web_search' in visionBody, false);
  assert.deepEqual(visionBody.web_search_options, { search_context_size: 'low' });

  const textJsonBody = buildAsiOneRequestBody({
    model: 'asi1-ultra',
    prompt: 'Return JSON.',
    responseFormatJson: true,
  });
  assert.deepEqual(textJsonBody.response_format, { type: 'json_object' });
  assert.equal('max_reasoning_tokens' in textJsonBody, false);
});

test('sanitizeSecretError redacts tokens and explicit secrets', () => {
  const secret = 'custom_super_secret_token_999';
  const cleaned = sanitizeSecretError(
    `auth failed sk_1234567890abcdef sk-1234567890abcdef AIzaSyABCDEFGHIJKLMNOP Bearer tok_1234567890abcdef ${secret}`,
    secret
  );
  assert.equal(cleaned.includes('sk_1234567890abcdef'), false);
  assert.equal(cleaned.includes('sk-1234567890abcdef'), false);
  assert.equal(cleaned.includes('AIzaSyABCDEFGHIJKLMNOP'), false);
  assert.equal(cleaned.includes('tok_1234567890abcdef'), false);
  assert.equal(cleaned.includes(secret), false);
});

test('extractJsonBlock unwraps fenced markdown blocks', () => {
  assert.equal(extractJsonBlock('```json\n{"ok":true}\n```'), '{"ok":true}');
  assert.equal(extractJsonBlock('  [1,2,3]  '), '[1,2,3]');
  assert.equal(extractJsonBlock(''), '');
});

test('loadAsiOneConfig reads OpenCode config from OPENCODE_CONFIG_PATH safely', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dodo-oc-test-'));
  const cfgPath = path.join(dir, 'opencode.json');
  const prevPath = process.env.OPENCODE_CONFIG_PATH;
  const prevEnvKey = process.env.ASI_ONE_API_KEY;
  try {
    delete process.env.ASI_ONE_API_KEY;
    process.env.OPENCODE_CONFIG_PATH = cfgPath;

    await fs.writeFile(
      cfgPath,
      JSON.stringify({
        provider: {
          'asi-one': {
            options: {
              baseURL: 'https://api.asi1.ai/v1/',
              apiKey: 'sk_test_fake_value_123456',
            },
          },
        },
      }),
      'utf8'
    );
    const loaded = loadAsiOneConfig();
    assert.ok(loaded);
    assert.equal(loaded.baseURL, 'https://api.asi1.ai/v1');
    assert.equal(loaded.source, 'opencode_config');

    // Reject insecure non-loopback HTTP baseURL
    await fs.writeFile(
      cfgPath,
      JSON.stringify({
        provider: {
          'asi-one': {
            options: {
              baseURL: 'http://example.com/v1',
              apiKey: 'sk_test_fake_value_123456',
            },
          },
        },
      }),
      'utf8'
    );
    assert.equal(loadAsiOneConfig(), null);

    // Support plural `providers` fallback key
    await fs.writeFile(
      cfgPath,
      JSON.stringify({
        providers: {
          'asi-one': {
            options: {
              baseURL: 'http://127.0.0.1:9999/v1',
              apiKey: 'sk_test_fake_value_123456',
            },
          },
        },
      }),
      'utf8'
    );
    assert.equal(loadAsiOneConfig()?.baseURL, 'http://127.0.0.1:9999/v1');
  } finally {
    if (prevPath === undefined) delete process.env.OPENCODE_CONFIG_PATH;
    else process.env.OPENCODE_CONFIG_PATH = prevPath;
    if (prevEnvKey === undefined) delete process.env.ASI_ONE_API_KEY;
    else process.env.ASI_ONE_API_KEY = prevEnvKey;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('runAsiOne streams SSE chunks, strips response_format on vision, and redacts HTTP errors', async () => {
  const capturedBodies: Array<Record<string, unknown>> = [];
  let mode: 'stream' | 'error' | 'stream_error' | 'empty' = 'stream';
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      capturedBodies.push(JSON.parse(raw) as Record<string, unknown>);
      if (mode === 'error') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'bad key sk_mock_secret_value_abc' } }));
        return;
      }
      if (mode === 'stream_error') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write(`data: ${JSON.stringify({ error: { message: 'overloaded sk_mock_secret_value_abc' } })}\n\n`);
        res.end();
        return;
      }
      if (mode === 'empty') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: '   ' } }] }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: 'Plan: ' } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ citations: [{ title: 'Example Ref', url: 'https://example.com/ref' }], choices: [{ delta: { content: 'Hello ' } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'studio!' } }] })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');

  const prevKey = process.env.ASI_ONE_API_KEY;
  const prevBase = process.env.ASI_ONE_BASE_URL;
  process.env.ASI_ONE_API_KEY = 'sk_mock_secret_value_abc';
  process.env.ASI_ONE_BASE_URL = `http://127.0.0.1:${addr.port}/v1`;

  try {
    const thoughts: string[] = [];
    const texts: string[] = [];
    const out = await runAsiOne(
      {
        task: 'chat',
        prompt: 'Describe.',
        images: [{ mimeType: 'image/png', base64: 'iVBORw0KGgo=' }],
        enableSearch: true,
      },
      {
        onThought: (d) => thoughts.push(d),
        onText: (d) => texts.push(d),
      },
      { stream: true, responseFormatJson: true }
    );
    assert.equal(out.text, 'Hello studio!');
    assert.equal(out.thinkingText, 'Plan: ');
    assert.deepEqual(out.sources, [{ title: 'Example Ref', url: 'https://example.com/ref' }]);
    assert.equal(thoughts.join(''), 'Plan: ');
    assert.equal(texts.join(''), 'Hello studio!');
    assert.equal('response_format' in capturedBodies[0], false);
    assert.equal('max_reasoning_tokens' in capturedBodies[0], false);

    mode = 'error';
    await assert.rejects(
      () => runAsiOne({ task: 'chat', prompt: 'hi' }),
      (err: Error) => err.message.includes('HTTP 401') && !err.message.includes('sk_mock_secret_value_abc')
    );

    mode = 'stream_error';
    await assert.rejects(
      () => runAsiOne({ task: 'chat', prompt: 'hi' }, undefined, { stream: true }),
      (err: Error) => err.message.includes('stream error') && !err.message.includes('sk_mock_secret_value_abc')
    );

    mode = 'empty';
    await assert.rejects(
      () => runAsiOne({ task: 'chat', prompt: 'hi' }),
      /empty response/i
    );
  } finally {
    if (prevKey === undefined) delete process.env.ASI_ONE_API_KEY;
    else process.env.ASI_ONE_API_KEY = prevKey;
    if (prevBase === undefined) delete process.env.ASI_ONE_BASE_URL;
    else process.env.ASI_ONE_BASE_URL = prevBase;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('runCodexExec parses JSONL search results, final_answer, and failure events', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dodo-codex-bin-'));
  const fakeBin = path.join(dir, 'fake-codex');
  const prevBin = process.env.CODEX_BIN;
  const prevMode = process.env.FAKE_CODEX_MODE;

  await fs.writeFile(
    fakeBin,
    `#!/usr/bin/env node
const mode = process.env.FAKE_CODEX_MODE || 'ok';
if (mode === 'fail') {
  console.log(JSON.stringify({ type: 'turn.failed', error: { message: 'quota exhausted' } }));
  process.exit(1);
}
console.log(JSON.stringify({ type: 'item.started', item: { type: 'web_search', query: 'studio lighting' } }));
console.log(JSON.stringify({ type: 'item.completed', item: { type: 'web_search', query: 'studio lighting', results: [{ title: 'Docs', url: 'https://example.com/light' }, { title: 'JS', url: 'javascript:alert(1)' }] } }));
console.log(JSON.stringify({ type: 'item.completed', item: { type: 'reasoning', text: 'Checking refs' } }));
console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', phase: 'commentary', text: 'Intermediate note' } }));
console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', phase: 'final_answer', text: 'Final crisp answer' } }));
`,
    'utf8'
  );
  await fs.chmod(fakeBin, 0o755);
  process.env.CODEX_BIN = fakeBin;

  try {
    process.env.FAKE_CODEX_MODE = 'ok';
    const seenSearch: string[] = [];
    const res = await runCodexExec(
      {
        task: 'search',
        prompt: 'Look up lighting',
        enableSearch: true,
        images: [{ mimeType: 'image/png', base64: 'iVBORw0KGgo=' }],
      },
      {
        onSearch: (status) => seenSearch.push(status),
      }
    );
    assert.equal(res.text, 'Final crisp answer');
    assert.equal(res.thinkingText, 'Checking refs');
    assert.deepEqual(res.sources, [{ title: 'Docs', url: 'https://example.com/light' }]);
    assert.deepEqual(seenSearch, ['searching', 'done']);

    process.env.FAKE_CODEX_MODE = 'fail';
    await assert.rejects(
      () => runCodexExec({ task: 'chat', prompt: 'hi' }),
      /quota exhausted/i
    );
  } finally {
    if (prevBin === undefined) delete process.env.CODEX_BIN;
    else process.env.CODEX_BIN = prevBin;
    if (prevMode === undefined) delete process.env.FAKE_CODEX_MODE;
    else process.env.FAKE_CODEX_MODE = prevMode;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('runWithProviderFallback falls back cleanly and never splices partial text streams', async () => {
  const order: string[] = [];
  const res = await runWithProviderFallback({
    options: { task: 'segment', preference: 'codex', prompt: 'seg' },
    runners: {
      codex: async () => {
        order.push('codex');
        throw new Error('codex down');
      },
      'asi-ultra': async () => {
        order.push('asi-ultra');
        throw new Error('asi down');
      },
      gemini: async () => {
        order.push('gemini');
        return { text: 'from-gemini', thinkingText: '', sources: [], model: 'gemini-3.5-flash-lite' };
      },
    },
  });
  assert.deepEqual(order, ['codex', 'asi-ultra', 'gemini']);
  assert.equal(res.provider, 'gemini');
  assert.equal(res.fallbackUsed, true);
  assert.equal(res.attemptedProviders.length, 3);

  // Must NOT fall back if provider already emitted user-visible text
  let secondCalled = false;
  await assert.rejects(
    () =>
      runWithProviderFallback({
        options: { task: 'chat', preference: 'asi-ultra', prompt: 'hello' },
        callbacks: { onText: () => undefined },
        runners: {
          'asi-ultra': async (_opts, cb) => {
            cb?.onText?.('partial ');
            throw new Error('dropped mid-stream');
          },
          codex: async () => {
            secondCalled = true;
            return { text: 'should-not-run', thinkingText: '', sources: [], model: 'gpt-6-luna' };
          },
        },
      }),
    /dropped mid-stream/i
  );
  assert.equal(secondCalled, false);

  // Must NOT fall back if caller aborted
  const ac = new AbortController();
  let abortSecondCalled = false;
  await assert.rejects(
    () =>
      runWithProviderFallback({
        options: { task: 'chat', preference: 'codex', prompt: 'hello', signal: ac.signal },
        runners: {
          codex: async () => {
            ac.abort();
            throw new Error('aborted');
          },
          'asi-ultra': async () => {
            abortSecondCalled = true;
            return { text: 'nope', thinkingText: '', sources: [], model: 'asi1-ultra' };
          },
        },
      }),
    /aborted/i
  );
  assert.equal(abortSecondCalled, false);
});

test('runCodexExec reports exit status on silent failure, handles stdin early exit, and skips spawn when aborted during setup', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dodo-codex-edge-'));
  const silentFail = path.join(dir, 'silent-fail');
  const markerPath = path.join(dir, 'spawned.txt');
  const recordSpawn = path.join(dir, 'record-spawn');
  const prevBin = process.env.CODEX_BIN;

  await fs.writeFile(silentFail, '#!/usr/bin/env node\nprocess.exit(2);\n', 'utf8');
  await fs.chmod(silentFail, 0o755);
  await fs.writeFile(
    recordSpawn,
    `#!/usr/bin/env node\nrequire("fs").writeFileSync(${JSON.stringify(markerPath)}, "ran");\n`,
    'utf8'
  );
  await fs.chmod(recordSpawn, 0o755);

  try {
    process.env.CODEX_BIN = silentFail;
    await assert.rejects(
      () => runCodexExec({ task: 'chat', prompt: 'x'.repeat(40_000) }),
      /exited with status 2/i
    );

    process.env.CODEX_BIN = recordSpawn;
    const ac = new AbortController();
    const pending = runCodexExec({
      task: 'chat',
      prompt: 'hi',
      images: [{ mimeType: 'image/png', base64: Buffer.alloc(120_000).toString('base64') }],
      signal: ac.signal,
    });
    ac.abort();
    await assert.rejects(() => pending, /aborted/i);
    await new Promise((r) => setTimeout(r, 120));
    const ran = await fs.access(markerPath).then(() => true, () => false);
    assert.equal(ran, false);
  } finally {
    if (prevBin === undefined) delete process.env.CODEX_BIN;
    else process.env.CODEX_BIN = prevBin;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('runAsiOne streams CRLF-delimited SSE chunks incrementally', async () => {
  const server = http.createServer((req, res) => {
    req.resume();
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'First ' } }] })}\r\n\r\n`);
    setTimeout(() => {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Second' } }] })}\r\n\r\n`);
      res.write('data: [DONE]\r\n\r\n');
      res.end();
    }, 120);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');

  const prevKey = process.env.ASI_ONE_API_KEY;
  const prevBase = process.env.ASI_ONE_BASE_URL;
  process.env.ASI_ONE_API_KEY = 'sk_crlf_test_key_12345';
  process.env.ASI_ONE_BASE_URL = `http://127.0.0.1:${addr.port}/v1`;

  try {
    const arrivals: number[] = [];
    const t0 = Date.now();
    const out = await runAsiOne(
      { task: 'chat', prompt: 'hi' },
      { onText: () => arrivals.push(Date.now() - t0) },
      { stream: true }
    );
    assert.equal(out.text, 'First Second');
    assert.equal(arrivals.length, 2);
    assert.ok(
      arrivals[1] - arrivals[0] >= 50,
      `Expected incremental CRLF streaming, got arrivals=${JSON.stringify(arrivals)}`
    );
  } finally {
    if (prevKey === undefined) delete process.env.ASI_ONE_API_KEY;
    else process.env.ASI_ONE_API_KEY = prevKey;
    if (prevBase === undefined) delete process.env.ASI_ONE_BASE_URL;
    else process.env.ASI_ONE_BASE_URL = prevBase;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
