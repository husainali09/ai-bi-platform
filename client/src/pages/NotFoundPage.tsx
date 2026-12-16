import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <div className="card not-found">
      <h1>Page not found</h1>
      <p className="muted">That page doesn't exist.</p>
      <Link to="/">Back to the dashboard</Link>
    </div>
  );
}
