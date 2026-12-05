import ApiStatus from './ApiStatus.jsx';

export default function AppHeader() {
  return (
    <header className="app-header">
      <h1 className="app-title">AI Knowledge Inbox</h1>
      <ApiStatus />
    </header>
  );
}
