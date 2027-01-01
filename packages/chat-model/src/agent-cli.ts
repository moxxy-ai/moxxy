import type { AgentCliOrigin, AgentCliReport } from '@moxxy/sdk';

export interface AgentCliNotice {
  readonly provider: string;
  /** The CLI's command, which names it to `moxxy agents`. */
  readonly command: string;
  /**
   * `required`: the connection cannot work until it is installed or updated, or starts again.
   * `issue`: the installed version has a known problem with Moxxy, and no fixed one is out yet.
   */
  readonly severity: 'required' | 'available' | 'issue';
  /** What fixes it from Moxxy; null when only the app the CLI is part of can. */
  readonly action: 'install' | 'update' | null;
  readonly text: string;
}

/** What a surface knows of a connection: its name, the agent's, and the last check of its CLI. */
export interface AgentConnectionLike {
  readonly name: string;
  readonly agentName?: string;
  readonly agentCli?: AgentCliReport;
}

/**
 * What to tell the person about an agent connection's CLI — missing, too old,
 * not starting, or behind the vendor's latest — so every surface says the same. Null when
 * there is nothing to say.
 */
export function agentCliNotice(connection: AgentConnectionLike): AgentCliNotice | null {
  const report = connection.agentCli;
  if (!report) return null;
  const agent = connection.agentName ?? connection.name;
  const base = { provider: connection.name, command: report.command };
  const file = agentCliFile(report);
  const where = file ? ` at ${file}` : '';
  const hint = agentCliUpdateHint(report, agent);
  switch (report.state) {
    case 'missing':
      return { ...base, severity: 'required', action: 'install', text: `${agent} is not installed` };
    case 'update-required': {
      const old = `${agent} ${report.installed ?? ''}`.trim() + `${where} is older than Moxxy works with`;
      return hint
        ? { ...base, severity: 'required', action: null, text: `${old} — ${hint}` }
        : { ...base, severity: 'required', action: 'update', text: `${old} — update it to ${report.minimum} or newer` };
    }
    case 'update-available': {
      // An app brings its own copy up to date; there is nothing to do here.
      // A broken version installed needs no word: the update is what fixes it.
      return report.latest && report.origin !== 'app'
        ? { ...base, severity: 'available', action: hint ? null : 'update', text: `${agent} ${report.latest} is out — you have ${report.installed ?? 'an older one'}${where}${hint ? ` — ${hint}` : ''}` }
        : null;
    }
    case 'current': {
      const text = agentCliKnownIssue(report, agent);
      return text ? { ...base, severity: 'issue', action: null, text } : null;
    }
    case 'unknown': {
      // One that starts and does not say its version may well work.
      if (!report.repair) return null;
      const broken = { ...base, severity: 'required' as const };
      const says = `${agent}${where} does not start`;
      const byHand = agentCliRepairHint(report, agent);
      if (byHand) return { ...broken, action: null, text: `${says} — ${byHand}` };
      return report.repair === 'install'
        ? { ...broken, action: 'install', text: `${says} — install it again` }
        : { ...broken, action: 'update', text: `${says} — update it to put it right` };
    }
    default:
      return null;
  }
}

/**
 * What Moxxy knows is wrong with the installed version, while no fixed one is
 * out; null otherwise. A held-back newest version is not told of here: the
 * installed one works, and the person has nothing to do.
 * Without `agent` it starts at the version, for a line that names the agent already.
 */
export function agentCliKnownIssue(report: AgentCliReport, agent?: string): string | null {
  const issue = report.knownIssue;
  if (!issue || issue.version !== report.installed) return null;
  const which = agent ? `${agent} ${issue.version}` : issue.version;
  return `${which} may not work well with Moxxy: ${issue.reason}. A fixed version is on the way`;
}

/**
 * Why the newest version is not offered; null when it is. Said only where it
 * matters: a version too old to work, which that update would have fixed.
 */
export function agentCliHeldBack(report: AgentCliReport, agent?: string): string | null {
  const issue = report.knownIssue;
  if (!issue || issue.version === report.installed) return null;
  const which = agent ? `${agent} ${issue.version}` : issue.version;
  return `${which} is out, but Moxxy holds it back: ${issue.reason}`;
}

/** How the file's origin reads after its path; the installer's and an unknown one need no word. */
const ORIGIN_LABEL: Readonly<Record<AgentCliOrigin, string>> = { installer: '', homebrew: 'Homebrew', winget: 'winget', npm: 'npm', bun: 'bun', pnpm: 'pnpm', yarn: 'yarn', volta: 'Volta', 'vite-plus': 'Vite+', mise: 'mise', app: '', unknown: '' };

/** The file a check was about, with where it came from ("/opt/homebrew/bin/claude (Homebrew)"); null when none was found. */
export function agentCliFile(report: AgentCliReport): string | null {
  if (!report.path) return null;
  const label = ORIGIN_LABEL[report.origin ?? 'unknown'];
  return label ? `${report.path} (${label})` : report.path;
}

/** The macOS app the checked CLI is part of ("ChatGPT.app"), which updates it; null for any other copy. */
export function agentCliApp(report: AgentCliReport): string | null {
  if (report.origin !== 'app') return null;
  const file = report.path;
  const at = file?.indexOf('.app/Contents/') ?? -1;
  if (!file || at < 0) return 'an app';
  const bundle = file.slice(0, at + '.app'.length);
  return bundle.slice(bundle.lastIndexOf('/') + 1);
}

/** What to say instead of offering Update. Older runners may report only the launcher path. */
export function agentCliUpdateHint(report: AgentCliReport, agent?: string): string | null {
  const app = agentCliApp(report);
  if (app) return report.manualUpdate ?? `it is part of ${app}, which updates it`;
  return agentCliHeldBack(report, agent) ?? report.manualUpdate ?? null;
}

/** What the person does about an agent that does not start; null when Moxxy brings it back, or it does start. */
export function agentCliRepairHint(report: AgentCliReport, agent?: string): string | null {
  if (report.repair === 'by-hand') return report.manualUpdate ?? null;
  if (report.repair !== 'update') return null;
  const heldBack = agentCliHeldBack(report, agent);
  return heldBack ? `${heldBack}. A fixed version is on the way` : agentCliUpdateHint(report, agent);
}

/** {@link agentCliNotice} for the conversation's active connection. */
export function activeAgentCliNotice(
  providers: ReadonlyArray<AgentConnectionLike>,
  activeProvider: string | null | undefined,
): AgentCliNotice | null {
  const info = providers.find((p) => p.name === activeProvider);
  return info ? agentCliNotice(info) : null;
}

/**
 * All that is worth saying at once: the active connection in full, then the
 * updates of the others. An agent not in use is never asked to install, and
 * gets only what the person can close.
 */
export function agentCliNotices(
  providers: ReadonlyArray<AgentConnectionLike>,
  activeProvider: string | null | undefined,
): ReadonlyArray<AgentCliNotice> {
  const active = activeAgentCliNotice(providers, activeProvider);
  const others = providers
    .filter((p) => p.name !== activeProvider)
    .map(agentCliNotice)
    .filter((n): n is AgentCliNotice => n?.severity === 'available' || n?.severity === 'issue');
  return active ? [active, ...others] : others;
}
