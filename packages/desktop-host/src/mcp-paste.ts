/**
 * An MCP server the person pastes in MCP settings, read into the entry the
 * runner adds. It takes what server docs show: an `mcpServers` (or `servers`)
 * block, a `"name": { … }` entry without its wrapper, or the server's bare
 * URL. Secrets never reach mcp.json: every env and header value moves into
 * the vault and the entry keeps a `${vault:NAME}` reference.
 */
import { randomUUID } from 'node:crypto';
import type { McpAddServerEntry } from '@moxxy/sdk';

const NOTHING = 'Paste a server’s JSON config or its URL.';
const VAULT_REF = /^\$\{vault:[^}]+\}$/;

type Raw = Record<string, unknown>;
const isRecord = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);

export function parseMcpPaste(text: string): McpAddServerEntry[] {
  const trimmed = text.trim();
  if (/^https?:\/\/\S+$/i.test(trimmed)) return [fromUrl(trimmed)];
  const json = readJson(trimmed);
  if (!isRecord(json)) throw new Error(NOTHING);
  const block = isRecord(json.mcpServers) ? json.mcpServers : isRecord(json.servers) ? json.servers : json;
  const entries = Object.entries(block).filter(([, value]) => isRecord(value));
  if (entries.length === 0) throw new Error('No MCP server found in what you pasted.');
  return entries.map(([name, value]) => fromConfig(name, value as Raw));
}

function readJson(text: string): unknown {
  if (!text) throw new Error(NOTHING);
  for (const candidate of [text, `{${text}}`]) {
    try {
      return JSON.parse(candidate);
    } catch {
      // A `"name": { … }` entry copied without its braces parses once wrapped.
    }
  }
  throw new Error(NOTHING);
}

function fromUrl(url: string): McpAddServerEntry {
  const host = new URL(url).hostname.split('.');
  const site = host.at(-2) ?? host.join('');
  return { name: slug(site), kind: kindOfUrl(url), url };
}

function fromConfig(rawName: string, value: Raw): McpAddServerEntry {
  const name = slug(rawName);
  const strings = (field: unknown) =>
    isRecord(field) ? Object.fromEntries(Object.entries(field).filter((pair): pair is [string, string] => typeof pair[1] === 'string')) : undefined;
  const url = typeof value.url === 'string' ? value.url : typeof value.serverUrl === 'string' ? value.serverUrl : undefined;
  if (url) {
    const kind = value.type === 'sse' || value.transport === 'sse' ? 'sse' : kindOfUrl(url);
    const headers = strings(value.headers);
    return { name, kind, url, ...(headers && Object.keys(headers).length ? { headers } : {}) };
  }
  const command = Array.isArray(value.command) ? value.command : typeof value.command === 'string' ? [value.command] : [];
  const [program, ...rest] = command.filter((part): part is string => typeof part === 'string');
  if (!program) throw new Error(`“${rawName}” has neither a command nor a url.`);
  const args = [...rest, ...(Array.isArray(value.args) ? value.args.filter((arg): arg is string => typeof arg === 'string') : [])];
  const env = strings(value.env ?? value.environment);
  return {
    name,
    kind: 'stdio',
    command: program,
    ...(args.length ? { args } : {}),
    ...(env && Object.keys(env).length ? { env } : {}),
    ...(typeof value.cwd === 'string' ? { cwd: value.cwd } : {}),
  };
}

function kindOfUrl(url: string): 'http' | 'sse' {
  return /\/sse\/?$/i.test(new URL(url).pathname) ? 'sse' : 'http';
}

function slug(name: string): string {
  const cleaned = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  if (!cleaned) throw new Error(`“${name}” cannot be used as a server name.`);
  return cleaned;
}

/** Each env and header value goes to the vault as `MCP_<SERVER>_<KEY>`; the entry keeps the reference. */
export async function keepMcpSecretsInVault(
  entries: ReadonlyArray<McpAddServerEntry>,
  setSecret: (name: string, value: string) => Promise<void>,
): Promise<McpAddServerEntry[]> {
  const out: McpAddServerEntry[] = [];
  for (const entry of entries) {
    const stash = async (values: Readonly<Record<string, string>> | undefined) => {
      if (!values) return undefined;
      const kept: Record<string, string> = {};
      for (const [key, value] of Object.entries(values)) {
        if (VAULT_REF.test(value)) {
          kept[key] = value;
          continue;
        }
        const prefix = `MCP_${entry.name}_${key}`.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 100);
        const vaultName = `${prefix}_${randomUUID().replaceAll('-', '')}`;
        await setSecret(vaultName, value);
        kept[key] = `\${vault:${vaultName}}`;
      }
      return kept;
    };
    const env = await stash(entry.env);
    const headers = await stash(entry.headers);
    out.push({ ...entry, ...(env ? { env } : {}), ...(headers ? { headers } : {}) });
  }
  return out;
}

export type McpAddResult = { readonly name: string; readonly ok: true; readonly toolCount: number } | { readonly name: string; readonly ok: false; readonly error: string };

/** Add every server in what the person pasted, one after another; one that fails does not stop the rest. */
export async function addPastedMcpServers(
  text: string,
  deps: {
    readonly setSecret: (name: string, value: string) => Promise<void>;
    readonly addServer: (entry: McpAddServerEntry) => Promise<{ readonly name: string; readonly toolCount: number }>;
  },
): Promise<McpAddResult[]> {
  const entries = parseMcpPaste(text);
  const results: McpAddResult[] = [];
  for (const entry of entries) {
    try {
      const secured = await keepMcpSecretsInVault([entry], deps.setSecret);
      const [config] = secured;
      if (!config) throw new Error('Missing MCP server configuration.');
      const added = await deps.addServer(config);
      results.push({ name: added.name, ok: true, toolCount: added.toolCount });
    } catch (err) {
      results.push({ name: entry.name, ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return results;
}
