import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="container section">
      <div className="state">
        <h1>Page not found.</h1>
        <p>There is nothing at this address.</p>
        <div className="actions">
          <Link className="btn btn-secondary" href="/">
            View all audits
          </Link>
        </div>
      </div>
    </div>
  );
}
