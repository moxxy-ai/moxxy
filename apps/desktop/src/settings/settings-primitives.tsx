/**
 * Shared list primitives for the settings tabs. Providers / MCP / Vault speak
 * one list language — a leading icon Tile, a name + status subtitle in a
 * flexible middle column, and a right-aligned StatusDot / Switch / Badge — so
 * every row lines up on the same grid. Section wraps a tab in its TabHeader +
 * optional search; CardList / Row render the rows; SearchBox / EmptyState are
 * the surrounding chrome.
 */

import { Icon } from '@moxxy/desktop-ui';
import { BarActions } from '../shell/InstrumentBar';
import { TabHeader } from './TabHeader';

export function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  readonly value: string;
  readonly onChange: (v: string) => void;
  readonly placeholder: string;
}): JSX.Element {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 9,
        padding: '9px 12px',
        background: 'var(--color-surface)',
        border: '1px solid var(--color-card-border)',
        borderRadius: 'var(--radius-block)',
      }}
    >
      <Icon name="search" size={15} style={{ color: 'var(--color-text-dim)', flexShrink: 0 }} />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        style={{
          flex: 1,
          minWidth: 0,
          border: 'none',
          outline: 'none',
          background: 'transparent',
          fontSize: 'var(--type-ui)',
          color: 'var(--color-text)',
        }}
      />
    </div>
  );
}

export function Section({
  title,
  count,
  description,
  actions,
  search,
  children,
}: {
  readonly title: string;
  readonly count?: number;
  readonly description?: string;
  readonly actions?: React.ReactNode;
  readonly search?: React.ReactNode;
  readonly children: React.ReactNode;
}): JSX.Element {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-12)' }}>
      {/* A tab's action belongs in the bar that names the tab. It used to sit
       *  inside the pane, level with the description, so "Add provider" floated
       *  over the prose explaining what a provider is. */}
      {actions && <BarActions>{actions}</BarActions>}
      <TabHeader
        title={title}
        {...(count !== undefined ? { count } : {})}
        {...(description ? { description } : {})}
      />
      {search}
      {children}
    </section>
  );
}

export function CardList({ children }: { readonly children: React.ReactNode }): JSX.Element {
  return (
    <ul
      role="list"
      style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}
    >
      {children}
    </ul>
  );
}

/** One kind of row inside a section: a small heading with its count and a line
 *  saying what sets this kind apart, over its own card list. */
export function CardGroup({
  id,
  title,
  count,
  description,
  actions,
  children,
}: {
  readonly id: string;
  readonly title: string;
  /** How many rows it holds; left out when the group is a short, fixed choice. */
  readonly count?: number;
  /** One line on what sets the group apart; left out when the name says enough. */
  readonly description?: string;
  /** What acts on the whole group, at the right end of its heading. */
  readonly actions?: React.ReactNode;
  readonly children: React.ReactNode;
}): JSX.Element {
  const headingId = `${id}-title`;
  return (
    <section className="card-group" aria-labelledby={headingId} data-testid={id}>
      <header className="card-group__head">
        <h3 id={headingId} className="card-group__title">
          {title}
        </h3>
        {count !== undefined && (
          <span className="card-group__count" aria-hidden="true">
            {count}
          </span>
        )}
        {actions && <div className="card-group__actions">{actions}</div>}
        {description && <p className="card-group__description">{description}</p>}
      </header>
      <CardList>{children}</CardList>
    </section>
  );
}

export function Row({
  tile,
  title,
  subtitle,
  trailing,
  below,
  badges,
  testId,
}: {
  readonly tile: React.ReactNode;
  readonly title: string;
  readonly subtitle?: string;
  readonly trailing?: React.ReactNode;
  /** Under the subtitle, e.g. a progress bar. */
  readonly below?: React.ReactNode;
  /** Beside the title, e.g. state chips, so the subtitle keeps the row's width. */
  readonly badges?: React.ReactNode;
  readonly testId?: string;
}): JSX.Element {
  return (
    <li
      {...(testId ? { 'data-testid': testId } : {})}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        padding: '13px 16px',
        background: 'var(--color-card-bg)',
        border: '1px solid var(--color-card-border)',
        borderRadius: 'var(--radius-card)',
      }}
    >
      {tile}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div data-row-title style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span
            style={{
              fontSize: 'var(--type-ui)',
              fontWeight: 600,
              color: 'var(--color-text)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {title}
          </span>
          {badges}
        </div>
        {subtitle && (
          <div style={{ marginTop: 2, fontSize: 'var(--type-row)', color: 'var(--color-text-dim)' }}>{subtitle}</div>
        )}
        {below}
      </div>
      {trailing}
    </li>
  );
}

export function Tile({
  children,
  bg,
  fg,
}: {
  readonly children: React.ReactNode;
  readonly bg: string;
  readonly fg: string;
}): JSX.Element {
  return (
    <span
      aria-hidden
      style={{
        width: 38,
        height: 38,
        flexShrink: 0,
        borderRadius: 'var(--radius-block)',
        background: bg,
        color: fg,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: 'var(--type-prose)',
        fontWeight: 700,
      }}
    >
      {children}
    </span>
  );
}

export function StatusDot({
  ok,
  okLabel,
  offLabel,
}: {
  readonly ok: boolean;
  readonly okLabel: string;
  readonly offLabel: string;
}): JSX.Element {
  return (
    <span
      style={{
        flexShrink: 0,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        fontSize: 'var(--type-row)',
        fontWeight: 600,
        color: ok ? 'var(--color-text-muted)' : 'var(--color-text-dim)',
      }}
    >
      <span
        aria-hidden
        style={{
          width: 8,
          height: 8,
          borderRadius: '50%',
          background: ok ? 'var(--color-green)' : 'var(--color-card-border-strong)',
          boxShadow: ok ? '0 0 0 3px color-mix(in srgb, var(--color-green) 16%, transparent)' : 'none',
        }}
      />
      {ok ? okLabel : offLabel}
    </span>
  );
}

/** iOS-style toggle — the MCP attach/detach control. */
export function Switch({
  on,
  onClick,
  label,
  disabled = false,
  busy = false,
}: {
  readonly on: boolean;
  readonly onClick: () => void;
  readonly label: string;
  readonly disabled?: boolean;
  /** True while the toggle's effect is in flight (e.g. the runner is starting
   *  the LAN bridge). Announces `aria-busy` so a screen reader knows the
   *  control is working rather than inert. */
  readonly busy?: boolean;
}): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={onClick}
      style={{
        flexShrink: 0,
        width: 42,
        height: 24,
        padding: 2,
        borderRadius: 'var(--radius-pill)',
        background: on ? 'var(--color-primary)' : 'var(--color-card-border-strong)',
        display: 'inline-flex',
        alignItems: 'center',
        transition: 'background 160ms ease',
        opacity: disabled ? 0.5 : 1,
        cursor: disabled ? 'not-allowed' : undefined,
      }}
    >
      <span
        aria-hidden
        style={{
          width: 20,
          height: 20,
          borderRadius: '50%',
          // Deliberate literal: the knob rides a colored/track fill in both
          // themes (iOS-style) — it must stay white even in dark mode.
          background: '#fff',
          boxShadow: 'var(--color-card-shadow)',
          transform: on ? 'translateX(18px)' : 'translateX(0)',
          transition: 'transform 160ms ease',
        }}
      />
    </button>
  );
}

export function Badge({ children }: { readonly children: React.ReactNode }): JSX.Element {
  return (
    <span
      style={{
        flexShrink: 0,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        fontSize: 'var(--type-label)',
        fontWeight: 700,
        padding: '3px 9px',
        borderRadius: 'var(--radius-pill)',
        background: 'color-mix(in srgb, var(--color-text-dim) 16%, transparent)',
        color: 'var(--color-text-muted)',
      }}
    >
      {children}
    </span>
  );
}

export function EmptyState({
  icon,
  text,
}: {
  readonly icon: Parameters<typeof Icon>[0]['name'];
  readonly text: string;
}): JSX.Element {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 12,
        padding: '44px 20px',
        border: '1px dashed var(--color-card-border)',
        borderRadius: 'var(--radius-card)',
        color: 'var(--color-text-dim)',
      }}
    >
      <Icon name={icon} size={22} />
      <p style={{ margin: 0, fontSize: 'var(--type-ui)' }}>{text}</p>
    </div>
  );
}

/** A titled card with its control on the right: one switch and what it does. */
export function SettingRow({ title, detail, children }: { title: string; detail: React.ReactNode; children: React.ReactNode }): JSX.Element {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 14,
        padding: '13px 16px',
        background: 'var(--color-card-bg)',
        border: '1px solid var(--color-card-border)',
        borderRadius: 'var(--radius-card)',
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 'var(--type-ui)', fontWeight: 600 }}>{title}</div>
        <div style={{ fontSize: 'var(--type-meta)', color: 'var(--color-text-muted)' }}>{detail}</div>
      </div>
      {children}
    </div>
  );
}
