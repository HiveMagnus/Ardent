import { AsyncLocalStorage } from 'node:async_hooks';
import { z } from 'zod';
import type { ArdentConfig } from './config.js';
import { ToolRegistry, type Tool, type ToolContext } from './tools.js';

const contexts = ['direct', 'scheduled', 'peer', 'mission', 'preview'] as const;
const toolName = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const origin = z.string().max(300).refine(value => {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && url.origin === value && !url.hostname.includes('*');
  } catch { return false; }
}, 'Expected a canonical HTTP(S) origin without credentials, path, query or fragment');
const origins = z.array(origin).max(64);
const grant = z.strictObject({
  // Automatic task work (e.g. inference, memory retrieval and hook requests).
  services: origins.default([]),
  // Each named tool gets its own list. [] grants the tool without network access.
  tools: z.record(toolName, origins).default({}),
});
export const ToolPolicySchema = z.partialRecord(z.enum(contexts), grant);
type Policy = z.infer<typeof ToolPolicySchema>;
const effect = z.enum(['read', 'memory-write', 'artifact-write', 'external-write']);
const toolSummary = z.strictObject({ name: toolName, effect, extension: z.boolean(), origins: origins.nullable() });
export const AccessSummary = z.strictObject({
  mode: z.enum(['enforced', 'unrestricted']),
  isolation: z.enum(['codex-read-only', 'native']),
  memory_scope: z.enum(['private', 'project']).nullable(),
  extensions: z.array(z.string().max(128)),
  credentials: z.array(z.enum(['codex-account', 'model-api', 'memory', 'research', 'peer', 'telegram', 'mattermost', 'control-read'])),
  destinations: z.array(z.strictObject({ service: z.enum(['model', 'memory', 'search', 'extraction', 'mattermost', 'telegram', 'control']), origin: origin.nullable() })),
  contexts: z.array(z.strictObject({
    context: z.enum(contexts), services: origins.nullable(), grants: z.record(toolName, origins).nullable(),
    sampled_at: z.string().datetime().nullable(), tools: z.array(toolSummary), denied: z.array(toolName),
  })),
});
type Summary = z.infer<typeof AccessSummary>;
type Snapshot = Pick<Summary['contexts'][number], 'tools' | 'denied' | 'sampled_at'>;
type Boundary = { allowed: ReadonlySet<string>; deny: () => void };
const active = new AsyncLocalStorage<Boundary>();
let guarded: typeof fetch | undefined;

// Use one async-local guard for core and reviewed extensions using global fetch.
// Non-task calls keep their original transport. Never silently follow a redirect
// from an approved destination. This is application policy, not process isolation.
export function requireTaskOrigin(target: URL): void {
  const boundary = active.getStore();
  if (boundary && (!['http:', 'https:'].includes(target.protocol) || !boundary.allowed.has(target.origin))) {
    boundary.deny();
    throw Object.assign(new Error('Destination denied by task network policy'), { code: 'NETWORK_DENIED' });
  }
}

function installGuard(): void {
  if (guarded && globalThis.fetch === guarded) return;
  const transport = globalThis.fetch;
  guarded = async (input, options) => {
    const boundary = active.getStore();
    if (!boundary) return transport(input, options);
    const request = new Request(input, options);
    const target = new URL(request.url);
    requireTaskOrigin(target);
    // The extraction service fetches a second URL on behalf of core or extension
    // news tools. Check the publisher as well as the immediate service.
    if (request.method === 'POST' && target.pathname.endsWith('/v1/scrape')) {
      const body = z.object({ url: z.string() }).parse(await request.clone().json());
      requireTaskOrigin(new URL(body.url));
    }
    return transport(request, { redirect: request.redirect === 'manual' ? 'manual' : 'error' });
  };
  globalThis.fetch = guarded;
}

export class TaskAccess {
  readonly #latest = new Map<ToolContext, Snapshot>();
  readonly #extensions = new Set<string>();
  readonly #policy: Policy | undefined;
  constructor(policy?: Policy) {
    this.#policy = policy === undefined ? undefined : ToolPolicySchema.parse(policy);
    if (this.#policy) installGuard();
  }

  markExtension(name: string): void { this.#extensions.add(name); }

  #within<T>(approved: string[], deny: () => void, run: () => T): T {
    if (globalThis.fetch !== guarded) throw new Error('Task network policy is unavailable');
    return active.run({ allowed: new Set(approved), deny }, run);
  }

  async run<T>(context: ToolContext, deny: () => void, run: () => Promise<T>): Promise<T> {
    return this.#policy ? this.#within(this.#policy[context]?.services ?? [], deny, run) : run();
  }

  scope(context: ToolContext, selected: ToolRegistry, base: readonly Tool[], deny: (tool: string) => void): ToolRegistry {
    const registry = new ToolRegistry();
    const snapshot: Snapshot = { sampled_at: new Date().toISOString(), tools: [], denied: [] };
    const grants = this.#policy?.[context]?.tools ?? {};
    for (const tool of selected.list(context)) {
      if (this.#policy && !Object.hasOwn(grants, tool.name)) {
        snapshot.denied.push(tool.name);
        continue;
      }
      const allowed = this.#policy ? grants[tool.name] ?? [] : null;
      snapshot.tools.push({ name: tool.name, effect: tool.effect, origins: allowed,
        extension: this.#extensions.has(tool.name) || !base.some(item => item.name === tool.name) });
      const reconcile = tool.reconcile;
      registry.register(allowed === null ? tool : {
        ...tool,
        invoke: (...args) => this.#within(allowed, () => deny(tool.name), () => tool.invoke(...args)),
        ...(reconcile ? { reconcile: (...args: Parameters<NonNullable<Tool['reconcile']>>) =>
          this.#within(allowed, () => deny(tool.name), () => reconcile.call(tool, ...args)) } : {}),
      });
    }
    this.#latest.set(context, snapshot);
    return registry;
  }

  summary(config: ArdentConfig, env: NodeJS.ProcessEnv, extensions: string[] = []): Summary {
    const credentials: Summary['credentials'] = [];
    const destinations: Summary['destinations'] = [];
    const resolve = (raw: string) => {
      const ref = /^\$\{([A-Z][A-Z0-9_]*)\}$/.exec(raw);
      return ref ? env[ref[1]!] : raw;
    };
    const add = (service: Summary['destinations'][number]['service'], raw: string) => {
      const parsed = URL.parse(resolve(raw) ?? '');
      destinations.push({ service, origin: origin.safeParse(parsed?.origin).data ?? null });
    };
    const codex = config.execution.backend === 'codex';
    if (codex) credentials.push(config.providers.codex.auth_mode === 'api_key' ? 'model-api' : 'codex-account');
    else {
      add('model', config.providers.llamacpp.base_url);
      if (env[config.providers.llamacpp.api_key_env]) credentials.push('model-api');
    }
    if (config.memory.provider === 'hivemem') { add('memory', config.memory.base_url); credentials.push('memory'); }
    if (config.a2a.enabled) credentials.push('peer');
    if (config.channels.telegram.enabled) { add('telegram', 'https://api.telegram.org'); credentials.push('telegram'); }
    if (config.channels.mattermost.enabled) { add('mattermost', config.channels.mattermost.base_url); credentials.push('mattermost'); }
    if (config.integrations.magnus_control.enabled || env.ARDENT_MAGNUS_CONTROL_TOOLS === 'true') {
      add('control', config.integrations.magnus_control.base_url);
      credentials.push('control-read');
    }
    if (config.research.enabled || resolve(config.research.searxng_url)) add('search', config.research.searxng_url);
    if (config.research.enabled || resolve(config.research.firecrawl_url)) add('extraction', config.research.firecrawl_url);
    if (env[config.research.firecrawl_token_env]) credentials.push('research');
    return AccessSummary.parse({
      mode: this.#policy ? 'enforced' : 'unrestricted', isolation: codex ? 'codex-read-only' : 'native',
      credentials, destinations, extensions,
      memory_scope: config.memory.provider === 'hivemem' ? config.memory.default_scope : null,
      contexts: contexts.map(context => ({
        context, services: this.#policy ? this.#policy[context]?.services ?? [] : null,
        grants: this.#policy ? (this.#policy[context]?.tools ?? {}) : null,
        ...(this.#latest.get(context) ?? { sampled_at: null, tools: [], denied: [] }),
      })),
    });
  }
}
