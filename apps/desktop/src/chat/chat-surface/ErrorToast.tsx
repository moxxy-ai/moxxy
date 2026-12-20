import { BugReporter } from '@/error-reports/BugReporter';
export function ErrorToast({ text }: { readonly text: string }): JSX.Element {
  return (
    <div
      role="alert"
      style={{
        position: 'fixed',
        left: '50%',
        bottom: 28,
        maxHeight: '80vh', overflow: 'auto', maxWidth: '90vw',
        transform: 'translateX(-50%)',
        padding: '8px 14px',
        background: 'var(--color-red)',
        color: '#fff',
        borderRadius: 'var(--radius-block)',
        fontSize: 'var(--type-ui)',
        boxShadow: '0 14px 28px -16px color-mix(in srgb, var(--color-red) 60%, transparent)',
      }}
    >
      {text} <BugReporter />
    </div>
  );
}
