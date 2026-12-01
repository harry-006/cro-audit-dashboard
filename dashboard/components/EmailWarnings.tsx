import type { EmailFlag } from '@/lib/types';
import { splitEmails } from './report-logic';
import { StatePanel } from './StatePanel';

function Addresses({ flags }: { flags: EmailFlag[] }) {
  return (
    <ul className="emails">
      {flags.map((flag) => (
        <li key={flag.address}>
          <strong>{flag.address}</strong>
          <span> in {flag.files.join(', ')}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Every flagged address, above the report and its downloads. `null` means the check itself
 * failed, which is not the same as finding nothing.
 */
export function EmailWarnings({ emails }: { emails: EmailFlag[] | null }) {
  if (emails === null) {
    return (
      <StatePanel level={2} tone="error" title="The email check did not run">
        <p>The report files could not be searched for email addresses. Read them before you share them.</p>
      </StatePanel>
    );
  }
  const { offSite, onSite } = splitEmails(emails);
  return (
    <>
      {offSite.length > 0 && (
        <StatePanel level={2} tone="error" title="Check before sharing: email not found on the audited site">
          <p>
            These addresses were not found in the captured page, so they may be private, such as the account that ran
            the audit. Remove them before you show or send this report. No client PDF can be made while they are in it.
          </p>
          <Addresses flags={offSite} />
        </StatePanel>
      )}
      {onSite.length > 0 && (
        <StatePanel level={2} title="Email address in this report">
          <p>
            Also found in the captured page, so probably a contact address quoted from the site. Check it before you
            share the report.
          </p>
          <Addresses flags={onSite} />
        </StatePanel>
      )}
    </>
  );
}
