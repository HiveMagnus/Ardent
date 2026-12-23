import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { pluginContext, pluginJobHandlers } from '../src/plugins.js';
import { boundedNewsHandler } from '../src/job-news-handlers.js';
import { JobDefinitionSchema } from '../src/job-engine.js';
import { ArdentRuntime } from '../src/runtime.js';
import { initProfile, loadConfig } from '../src/config.js';
import { configWriteProblems } from '../src/config-policy.js';
import { LlamaCppBackend } from '../src/llamacpp.js';
import { TaskAccess, ToolPolicySchema } from '../src/tool-policy.js';
import { defineTool, ToolRegistry } from '../src/tools.js';

const first = 'https://first.example.com';
const second = 'https://second.example.com';
const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; vi.restoreAllMocks(); });

it('requires exact origins, named contexts and a host edit', async () => {
  for (const url of [first + '/', first + '?private', first + '/path', 'https://user@example.com', 'https://*.example.com', 'file:///tmp']) {
    expect(ToolPolicySchema.safeParse({ direct: { services: [url] } }).success).toBe(false);
  }
  expect(ToolPolicySchema.safeParse({ unknown: {} }).success).toBe(false);
  const dir = await mkdtemp(join(tmpdir(), 'access-'));
  try {
    await initProfile(dir);
    const { config } = await loadConfig(dir);
    expect(configWriteProblems(config, [{ ...config, task_access: {} }])).toContain('task_access can only be changed on the profile host');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it('isolates concurrent tool, service and recovery grants, including peer and scheduled work', async () => {
  const sent: string[] = [];
  globalThis.fetch = async (target, init) => {
    expect(init?.redirect).toBe('error');
    sent.push(new Request(target).url);
    return new Response('ok');
  };
  const boundary = new TaskAccess(ToolPolicySchema.parse({
    peer: { services: [second], tools: { read: [first], other: [] } },
    scheduled: { tools: { read: [second] } },
  }));
  const tools = new ToolRegistry();
  tools.register(defineTool({ name: 'read', effect: 'read', contexts: ['peer','scheduled','mission','preview'],
    description: 'read', input: z.string(), output: z.string(), timeoutMs: 5000,
    handler: async url => { await Promise.resolve(); return (await fetch(url)).text(); },
    reconcile: async url => { await fetch(url); return { status: 'unknown' }; },
  }));
  const denied = vi.fn();
  const peer = boundary.scope('peer', tools, [], denied);
  const scheduled = boundary.scope('scheduled', tools, [], denied);
  expect(peer.get('other', 'peer')).toBeUndefined();
  for (const context of ['mission', 'preview'] as const) expect(boundary.scope(context, tools, [], denied).list(context)).toEqual([]);
  const signal = new AbortController().signal;
  const results = await boundary.run('peer', denied, async () => {
    await fetch(second);
    await expect(fetch(first)).rejects.toThrow('denied');
    await expect(fetch(second + '/v1/scrape', { method: 'POST', body: JSON.stringify({ url: first }) })).rejects.toThrow('denied');
    return Promise.all([peer.call('read', first, 'peer', signal), scheduled.call('read', second, 'scheduled', signal),
      peer.call('read', second, 'peer', signal), scheduled.call('read', first, 'scheduled', signal)]);
  });
  expect(results.map(r => r.ok)).toEqual([true, true, false, false]);
  await expect(peer.get('read','peer')!.reconcile!(second, { taskId:'a', callId:'b', idempotencyKey:'c', dispatchedMs:0 }, signal)).rejects.toThrow('denied');
  expect(denied).toHaveBeenCalledTimes(5);
  expect(sent).toEqual([second + '/', first + '/', second + '/']);
});

it('applies the ceiling after plugin selection and reports only actual model tools and sanitized origins', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'access-'));
  await initProfile(dir);
  const { config } = await loadConfig(dir);
  config.execution.backend = 'llamacpp';
  config.providers.llamacpp.base_url = first + '/sensitive-path';
  config.task_access = ToolPolicySchema.parse({ direct: { tools: { scoped: [] } } });
  const runtime = new ArdentRuntime(dir, config, {});
  vi.spyOn(LlamaCppBackend.prototype, 'discover').mockResolvedValue({ modelListed: true, contextTokens: 32768, supportsTools: true, supportsReasoningEffort: false, sampling: { temperature: null, topP: null }, reasoningFormat: null, chatFormat: null });
  vi.spyOn(LlamaCppBackend.prototype, 'countInputTokens').mockResolvedValue(100);
  const complete = vi.spyOn(LlamaCppBackend.prototype, 'complete')
    .mockResolvedValueOnce({ content:'', toolCalls:[{id:'one', type:'function', function:{ name:'scoped', arguments:'{}' }}] })
    .mockResolvedValueOnce({ content:'finished', toolCalls:[] });
  try {
    await runtime.usePlugins([{ name:'fixture', taskTools: ctx => ['scoped','hidden'].map(name => ctx.defineTool({
      name, description:name, contexts:['direct'], effect:'read', timeoutMs:1000, input:z.object({}), output:z.string(),
      handler: async () => (await fetch(second)).text(),
    })) }], {});
    const task = runtime.accept('hello', 'operator', 'direct');
    await runtime.run(task.id, {});
    expect(JSON.stringify(complete.mock.calls[0]?.[1])).toContain('scoped');
    expect(JSON.stringify(complete.mock.calls[0]?.[1])).not.toContain('hidden');
    expect(runtime.store.events(task.id, 0, 100).some(e => e.kind === 'network_denied')).toBe(true);
    const view = runtime.access.summary(config, {});
    expect(view.contexts[0]?.tools).toEqual([{name:'scoped', extension:true, effect:'read', origins:[]}]);
    expect(view.contexts[0]?.denied).toContain('hidden');
    expect(JSON.stringify(view)).not.toContain('sensitive-path');
  } finally { runtime.close(); await rm(dir, { recursive:true, force:true }); }
});

it('applies scheduled policy to background extension jobs and the independent news collector', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'access-job-'));
  await initProfile(dir);
  const { config } = await loadConfig(dir);
  config.task_access = {};
  config.research.searxng_url = first;
  const transport = vi.fn(async () => new Response('unexpected'));
  globalThis.fetch = transport;
  const runtime = new ArdentRuntime(dir, config, {});
  try {
    const input = { query:'news', purpose:'morning_briefing' };
    const job = JobDefinitionSchema.parse({ id:'scheduled-news', owner:'ardent', enabled:true, handler:'news.collect',
      schedule:{ cron:'20 5 * * *', timezone:'UTC', missed_window:'skip', catch_up_minutes:0 }, input, delivery:{kind:'none'},
      policy:{max_attempts:2, retry_backoff_seconds:60} });
    const args = { job, input, attempt:1, window_key:'fixture', scheduled_at:new Date(), now:new Date(), signal:AbortSignal.timeout(5000) };
    const registry = pluginJobHandlers([{ name:'fixture', jobHandlers: () => ({
      background: { input:z.unknown(), effect:'none', run:async () => { await fetch(first); throw Error('unexpected fetch'); } },
    }) }], pluginContext(runtime, {}), { news:boundedNewsHandler(runtime,{}) });
    await expect(registry.background!.run(args)).rejects.toThrow('denied');
    expect(JSON.stringify(await registry.news!.run(args))).toContain('TOOL_DENIED');
    expect(transport).not.toHaveBeenCalled();
  } finally { runtime.close(); await rm(dir, { recursive:true, force:true }); }
});
