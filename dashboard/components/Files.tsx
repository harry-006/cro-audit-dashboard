import type { Report } from '@/lib/types';
import { DOWNLOADS, emailsInFile, fileUrl, isNotWritten } from './report-logic';

export function Files({ auditId, report }: { auditId: string; report: Pick<Report, 'gaps' | 'emails'> }) {
  return (
    <>
      <h2>Report files</h2>
      <ul className="card files">
        {DOWNLOADS.map(({ name, what }) => {
          const flags = emailsInFile(report.emails, name);
          return (
            <li key={name}>
              <div>
                <code>{name}</code>
                <p>{what}</p>
                {flags.map((flag) => (
                  <p key={flag.address} className={flag.onSite ? 'files__flag' : 'files__flag files__flag--strong'}>
                    Contains {flag.address}
                    {flag.onSite ? ', also found on the site.' : ', not found on the site. Check before sharing.'}
                  </p>
                ))}
              </div>
              {isNotWritten(report.gaps, name) ? (
                <span className="note">Not written</span>
              ) : (
                <a className="btn btn-secondary btn-sm" href={fileUrl(auditId, name)} download aria-label={`Download ${name}`}>
                  Download
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
