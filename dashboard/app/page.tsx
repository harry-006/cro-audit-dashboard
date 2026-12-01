import { AuditForm } from '@/components/AuditForm';
import { History } from '@/components/History';

export default function Home() {
  return (
    <>
      <div className="band">
        <section className="container hero">
          <h1>Find what stops a homepage converting.</h1>
          <p className="lead">
            We capture the homepage, check its tracking and review what we captured. Each finding explains what it may
            cost in sales and how to fix it.
          </p>
          <AuditForm />
        </section>
      </div>
      <div className="container section">
        <History />
      </div>
    </>
  );
}
