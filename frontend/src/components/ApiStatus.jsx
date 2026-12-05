import { useApiStatus } from '../hooks/useApiStatus.js';

const LABELS = {
  checking: 'Checking server…',
  online: 'Server online',
  offline: 'Server unreachable',
};

/** Small badge showing whether the backend and its database are reachable. */
export default function ApiStatus() {
  const { status, message } = useApiStatus();

  return (
    <span className={`api-status api-status--${status}`} role="status" title={message ?? undefined}>
      <span className="api-status__dot" aria-hidden="true" />
      {LABELS[status]}
    </span>
  );
}
