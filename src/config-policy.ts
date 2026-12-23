import { lstat, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';
import type { ArdentConfig } from './config.js';

/**
 * Which environment variable each configuration field may name.
 *
 * The configuration holds names, never values: `token_env` and `api_key_env` fields name the
 * variable whose value is sent as a credential to that field's service, and a `${NAME}` value is
 * replaced by a variable when it is used. A field that named another purpose's variable would
 * send that purpose's credential to this field's URL. Two rules prevent it:
 *
 * - In any configuration, file or API, no field may name the management token variable.
 * - A change made through the management API may only name a variable that carries the field's
 *   purpose in its name. A name the profile already uses stays valid, whatever it is.
 */
type SecretField = { path: string; words: readonly string[]; example: string; read: (config: ArdentConfig) => string | undefined };

const SECRET_FIELDS: readonly SecretField[] = [
  { path: 'providers.llamacpp.api_key_env', words: ['LLAMA', 'MODEL', 'LLM'], example: 'ARDENT_LLAMA_API_KEY', read: config => config.providers.llamacpp.api_key_env },
  { path: 'memory.token_env', words: ['HIVEMEM', 'MEMORY'], example: 'ARDENT_HIVEMEM_TOKEN', read: config => config.memory.provider === 'hivemem' ? config.memory.token_env : undefined },
  { path: 'research.firecrawl_token_env', words: ['FIRECRAWL'], example: 'FIRECRAWL_API_KEY', read: config => config.research.firecrawl_token_env },
  { path: 'channels.telegram.token_env', words: ['TELEGRAM'], example: 'TELEGRAM_BOT_TOKEN', read: config => config.channels.telegram.token_env },
  { path: 'channels.mattermost.token_env', words: ['MATTERMOST'], example: 'MATTERMOST_TOKEN', read: config => config.channels.mattermost.token_env },
  { path: 'integrations.magnus_control.token_env', words: ['MAGNUS'], example: 'ARDENT_MAGNUS_READ_TOKEN', read: config => config.integrations.magnus_control.token_env }
];
const MANAGEMENT_TOKEN_FIELD: SecretField = { path: 'api.token_env', words: ['API_TOKEN'], example: 'ARDENT_API_TOKEN', read: config => config.api.token_env };

type ReferenceKind = 'url' | 'model' | 'workspace';
type ReferenceField = { path: string; kind: ReferenceKind; read: (config: ArdentConfig) => string | undefined };
const REFERENCE_FIELDS: readonly ReferenceField[] = [
  { path: 'providers.llamacpp.base_url', kind: 'url', read: config => config.providers.llamacpp.base_url },
  { path: 'providers.llamacpp.model', kind: 'model', read: config => config.providers.llamacpp.model },
  { path: 'providers.codex.model', kind: 'model', read: config => config.providers.codex.model },
  { path: 'memory.base_url', kind: 'url', read: config => config.memory.provider === 'hivemem' ? config.memory.base_url : undefined },
  { path: 'memory.workspace_id', kind: 'workspace', read: config => config.memory.provider === 'hivemem' ? config.memory.workspace_id : undefined },
  { path: 'research.searxng_url', kind: 'url', read: config => config.research.searxng_url },
  { path: 'research.firecrawl_url', kind: 'url', read: config => config.research.firecrawl_url },
  { path: 'a2a.public_url', kind: 'url', read: config => config.a2a.public_url },
  { path: 'channels.mattermost.base_url', kind: 'url', read: config => config.channels.mattermost.base_url },
  { path: 'integrations.magnus_control.base_url', kind: 'url', read: config => config.integrations.magnus_control.base_url }
];
const REFERENCE_RULE: Record<ReferenceKind, { fits: (name: string) => boolean; rule: string }> = {
  url: { fits: name => name.endsWith('_URL'), rule: 'ends with _URL' },
  model: { fits: name => name.includes('MODEL'), rule: 'contains MODEL' },
  workspace: { fits: name => name.includes('WORKSPACE'), rule: 'contains WORKSPACE' }
};

/** The variable a `${NAME}` value names, if the value is one. */
export function referencedVariable(value: string | undefined): string | undefined {
  return value === undefined ? undefined : /^\$\{([A-Z][A-Z0-9_]*)\}$/.exec(value)?.[1];
}

/** Every variable the configuration sends somewhere as a credential, with the field that names it. The management token is not among them. */
export function configSecretVariables(config: ArdentConfig): Array<{ path: string; name: string }> {
  return SECRET_FIELDS.flatMap(field => { const name = field.read(config); return name ? [{ path: field.path, name }] : []; });
}

/** A Codex command is found on PATH by its bare name, or is one absolute path. Codex runs in an empty directory, so nothing is relative. */
function codexCommandShapeProblem(command: string): string | undefined {
  if (/^[A-Za-z0-9._-]+$/.test(command)) return undefined;
  if (isAbsolute(command) && !/\s/.test(command) && !command.split('/').includes('..')) return undefined;
  return 'providers.codex.command must be a command name found on PATH (such as codex) or an absolute path without spaces or ".." segments';
}

/** What makes a configuration invalid wherever it comes from (profile file or management API). */
export function configPolicyProblems(config: ArdentConfig): string[] {
  const problems: string[] = [];
  const management = config.api.token_env;
  for (const { path, name } of configSecretVariables(config))
    if (name === management) problems.push(`${path} names ${name}, the management token variable (api.token_env); give ${path} a variable of its own`);
  for (const field of REFERENCE_FIELDS)
    if (referencedVariable(field.read(config)) === management) problems.push(`${field.path} refers to \${${management}}, the management token variable (api.token_env); refer to a variable of its own`);
  const command = codexCommandShapeProblem(config.providers.codex.command);
  if (command) problems.push(command);
  return problems;
}

const HOST_EDIT = 'edit config.yaml on the host to use another name';

/**
 * What a configuration written through the management API may not change, compared with the
 * configurations the profile already has (`baselines`: the saved file and the running one).
 */
export function configWriteProblems(next: ArdentConfig, baselines: readonly ArdentConfig[]): string[] {
  const problems: string[] = [];
  if (!baselines.some(base => JSON.stringify(base.task_access) === JSON.stringify(next.task_access)))
    problems.push('task_access can only be changed on the profile host');
  for (const field of [MANAGEMENT_TOKEN_FIELD, ...SECRET_FIELDS]) {
    const name = field.read(next);
    if (!name || baselines.some(baseline => field.read(baseline) === name) || field.words.some(word => name.includes(word))) continue;
    problems.push(`${field.path} may be changed through the management API only to a variable whose name contains ${field.words.join(' or ')} (for example ${field.example}), not ${name}; ${HOST_EDIT}`);
  }
  for (const field of REFERENCE_FIELDS) {
    const value = field.read(next);
    const name = referencedVariable(value);
    if (!name || baselines.some(baseline => field.read(baseline) === value) || REFERENCE_RULE[field.kind].fits(name)) continue;
    problems.push(`${field.path} may be changed through the management API only to a reference whose variable name ${REFERENCE_RULE[field.kind].rule}, not \${${name}}; ${HOST_EDIT}`);
  }
  return problems;
}

/** Whether a write changes `providers.codex.command` from every configuration the profile already has. */
export function codexCommandChanged(next: ArdentConfig, baselines: readonly ArdentConfig[]): boolean {
  return !baselines.some(baseline => baseline.providers.codex.command === next.providers.codex.command);
}

/**
 * Why a Codex command set through the management API is not accepted, if so. A bare name is
 * looked up on the gateway's PATH. A path must name a file called `codex` that, like the
 * directory holding it, belongs to root or to this account and cannot be written by anyone
 * else, so the API cannot point the runtime at a program another account placed.
 */
export async function codexCommandWriteProblem(command: string, uid: number | undefined = process.getuid?.()): Promise<string | undefined> {
  if (command === 'codex') return undefined;
  const refuse = (reason: string) => `providers.codex.command may be changed through the management API only to codex (found on PATH) or to an installed Codex executable: ${reason}; edit config.yaml on the host to use another program`;
  if (!isAbsolute(command) || !/(?:^|\/)codex$/.test(command)) return refuse('the path must be absolute and end in /codex');
  try {
    if ((await lstat(command)).isDirectory()) return refuse('the path is a directory');
    const target = await realpath(command);
    for (const [path, kind] of [[target, 'file'], [dirname(target), 'directory'], [dirname(command), 'directory']] as const) {
      const found = await stat(path);
      if (kind === 'file' ? !found.isFile() : !found.isDirectory()) return refuse('the path is not an executable file');
      if (found.uid !== 0 && found.uid !== uid) return refuse(`its ${kind} belongs to another account`);
      if ((found.mode & 0o022) !== 0) return refuse(`its ${kind} is writable by other accounts`);
    }
    if (((await stat(target)).mode & 0o111) === 0) return refuse('the file is not executable');
  } catch { return refuse('the file does not exist or cannot be read'); }
  return undefined;
}

/** Peer token variable names, with the peer that uses them. */
type PeerTokens = { id: string; token_env?: string | undefined; inbound_token_env?: string | undefined; outbound_token_env?: string | undefined };
function peerTokenVariables(peers: readonly PeerTokens[]): Array<{ id: string; name: string }> {
  return peers.flatMap(peer => [peer.token_env, peer.inbound_token_env, peer.outbound_token_env].flatMap(name => name ? [{ id: peer.id, name }] : []));
}

/** A peer token variable must be the peer's own: never the management token or a credential the configuration sends elsewhere. */
export function peerPolicyProblems(peers: readonly PeerTokens[], config: ArdentConfig): string[] {
  const taken = new Map<string, string>([...configSecretVariables(config).map(item => [item.name, item.path] as const), [config.api.token_env, 'api.token_env']]);
  return peerTokenVariables(peers).flatMap(({ id, name }) => taken.has(name)
    ? [`A2A peer ${id} names ${name}, which ${taken.get(name)} already uses; give the peer token a variable of its own`] : []);
}

/** A peer file written through the management API may add only token variables named for A2A peers; names the file already uses stay valid. */
export function peerWriteProblems(next: readonly PeerTokens[], current: readonly PeerTokens[]): string[] {
  const known = new Set(peerTokenVariables(current).map(item => item.name));
  return peerTokenVariables(next).flatMap(({ id, name }) => known.has(name) || name.includes('A2A') || name.includes('PEER') ? []
    : [`A2A peer ${id} may be given, through the management API, only a token variable whose name contains A2A or PEER (for example ARDENT_A2A_INBOUND_${id.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_TOKEN), not ${name}; edit the peers file on the host to use another name`]);
}
