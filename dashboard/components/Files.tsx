import type { Report } from '@/lib/types';
import { DownloadPdf } from './DownloadPdf';
import { DOWNLOADS, emailsInFile, fileUrl, isNotWritten } from './report-logic';

export function Files({ auditId, report }: { auditId: string; report: Pick<Report, 'gaps' | 'emails'> }) {
  return (
    <>
      <h2>Report files</h2>
      <ul className="files">
        <li className="card raised">
          <h3>Client PDF</h3>
          <p>A designed report to send to the client. It leaves out the internal review notes and unreviewed tracking issues.</p>
          <div className="files__action">
            <DownloadPdf auditId={auditId} variant="secondary" />
          </div>
        </li>
        {DOWNLOADS.map(({ name, what }) => {
          const flags = emailsInFile(report.emails, name);
          return (
            <li key={name} className="card">
              <h3>
                <code>{name}</code>
              </h3>
              <p>{what}</p>
              {flags.map((flag) => (
                <p key={flag.address} className={flag.onSite ? 'files__flag' : 'files__flag files__flag--strong'}>
                  Contains {flag.address}
                  {flag.onSite ? ', also found on the site.' : ', not found on the site. Check before sharing.'}
                </p>
              ))}
              <div className="files__action">
                {isNotWritten(report.gaps, name) ? (
                  <span className="note">Not written</span>
                ) : (
                  <a
                    className="btn btn-secondary btn-sm"
                    href={fileUrl(auditId, name)}
                    download
                    aria-label={`Download ${name}`}
                  >
                    Download
                  </a>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
