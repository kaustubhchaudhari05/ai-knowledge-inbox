/**
 * Inline feedback line. Errors use role="alert" so screen readers announce them;
 * other messages use role="status".
 * @param {{ type: 'error' | 'success' | 'info', children: React.ReactNode }} props
 */
export default function StatusMessage({ type, children }) {
  return (
    <p className={`status-message status-message--${type}`} role={type === 'error' ? 'alert' : 'status'}>
      {children}
    </p>
  );
}
