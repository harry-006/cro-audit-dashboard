import { AuditForm } from '@/components/AuditForm';
import { History } from '@/components/History';

export default function Home() {
  return (
    <>
      <section className="region">
        <div>
          <h1>Audit a homepage</h1>
          <p className="note lede">Scripts capture the page first. Claude then reviews the captured files.</p>
        </div>
        <AuditForm />
      </section>
      <History />
    </>
  );
}
