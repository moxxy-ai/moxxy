import type { CSSProperties } from 'react';

/**
 * Inline button styles with literal fallbacks: the report controls also show
 * on the error screen, which must stay readable when the app stylesheet
 * failed to load (see ErrorBoundary).
 */
const base: CSSProperties = {
  height: 32,
  padding: '0 14px',
  borderRadius: 'var(--radius-block, 8px)',
  fontWeight: 600,
  fontSize: 'var(--type-ui, 13px)',
  cursor: 'pointer',
};

export const primaryButtonStyle: CSSProperties = {
  ...base,
  border: '1px solid var(--color-action, #d62a00)',
  background: 'var(--color-action, #d62a00)',
  color: 'var(--color-on-action, #fff)',
};

export const secondaryButtonStyle: CSSProperties = {
  ...base,
  border: '1px solid var(--color-card-border-strong, #c9ccd6)',
  background: 'transparent',
  color: 'var(--color-text, #0b0d12)',
};
