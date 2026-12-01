import type { Finding } from '@/lib/types';
import { byImportance } from './report-logic';
import { QueryLink, useReportUrl } from './report-url';
import { showTabs } from './ScoreSummary';
import { Tag } from './Tag';

const SHOWN = 3;

/** Opens the finding below and takes a keyboard or screen reader to it. */
export function follow() {
  // After the click the address changes and the detail renders; only then can it take focus.
  setTimeout(() => {
    showTabs();
    document.getElementById('finding-title')?.focus({ preventScroll: true });
  }, 50);
}

/** The most important findings, taken as they are from the report. */
export function FixFirst({ findings }: { findings: Finding[] }) {
  const { href } = useReportUrl();
  if (findings.length === 0) return null;
  return (
    <section className="region" aria-labelledby="first-title">
      <div className="region__head">
        <h2 id="first-title" className="title">
          What to fix first
        </h2>
        <p className="note">Highest priority first, in the order the audit listed them.</p>
      </div>
      <ol className="first">
        {byImportance(findings)
          .slice(0, SHOWN)
          .map((finding, index) => (
            <li key={finding.id} className="card linked first__card">
              <div className="first__top">
                <span className="first__rank" aria-hidden="true">
                  {index + 1}
                </span>
                <Tag word={finding.priority} />
              </div>
              <h3>
                <QueryLink
                  className="stretched"
                  href={href({ tab: 'findings', priority: null, finding: finding.id })}
                  onClick={follow}
                >
                  {finding.title}
                </QueryLink>
              </h3>
              <p className="label">Fix</p>
              <p className="first__fix">{finding.fix || 'Not recorded.'}</p>
              <p className="first__meta">
                {finding.category || 'No category'} · Effort: {finding.effort || 'not recorded'}
              </p>
            </li>
          ))}
      </ol>
    </section>
  );
}
