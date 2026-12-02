import { AuditForm } from '@/components/AuditForm';
import { History } from '@/components/History';
import { historyVisible } from '@/lib/history';
import { isLive } from '@/lib/start';

// The mode is read when the page is requested, not when the app is built.
export const dynamic = 'force-dynamic';

/** What an audit does, in the order it does it. */
const COVERS = [
  { title: 'The homepage', text: 'We capture it on desktop and phone, with the rendered page.' },
  { title: 'Its tracking', text: 'We check which analytics tags load on the page.' },
  { title: 'The findings', text: 'Each one explains what it may cost in sales and how to fix it.' },
];

export default function Home() {
  return (
    <>
      <div className="band">
        <section className="container hero home">
          <div className="home__intro">
            <h1>Find what stops a homepage converting.</h1>
            <p className="lead">
              We capture the homepage, check its tracking and review what we captured. You get the fixes in order of
              priority.
            </p>
          </div>
          <div className="card raised home__form">
            <h2>Run an audit.</h2>
            <AuditForm sample={!isLive()} />
          </div>
          <ul className="home__covers" aria-label="What an audit covers">
            {COVERS.map(({ title, text }) => (
              <li key={title} className="card">
                <h2>{title}</h2>
                <p>{text}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {historyVisible() && (
        <div className="container section">
          <History />
        </div>
      )}
    </>
  );
}
