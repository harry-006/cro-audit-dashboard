'use client';

import { Suspense, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { EmailFlag, Job, Report } from '@/lib/types';
import { BottomLine } from './BottomLine';
import { Categories } from './Categories';
import { Crumbs } from './Crumbs';
import { DownloadPdf } from './DownloadPdf';
import { EmailWarnings } from './EmailWarnings';
import { Files } from './Files';
import { Findings } from './Findings';
import { FixFirst } from './FixFirst';
import { Plan } from './Plan';
import { fileUrl, formatDate, gapLines, safeHttpUrl, siteLabel, TABS, type Tab } from './report-logic';
import { go, QueryLink, useReportUrl } from './report-url';
import { ReportSkeleton } from './ReportSkeleton';
import { ReviewNotes } from './ReviewNotes';
import { RunAgain } from './RunAgain';
import { ScoreSummary, showTabs } from './ScoreSummary';
import { Screenshots } from './Screenshots';
import { Speed } from './Speed';
import { StatePanel } from './StatePanel';
import { Tracking } from './Tracking';
import { useServed } from './use-served';
import '@/styles/report.css';

/** The body of GET /api/audits/:id for a job whose step is "done". */
export type DoneAudit =
  | { job: Job; report: Report }
  /** `emails` is null when the email check failed too. */
  | { job: Job; reportError: string; emails: EmailFlag[] | null };

export type ReportViewProps = {
  data: DoneAudit;
  /**
   * Starts a new audit with the same address and numbers. Omit it to hide "Run again".
   * Reject with an Error to show its message, for example when another audit is running.
   */
  onRunAgain?: () => void | Promise<void>;
};

export function ReportView({ data, onRunAgain }: ReportViewProps) {
  const runAgain = onRunAgain ? <RunAgain onRunAgain={onRunAgain} /> : null;
  return (
    // useSearchParams needs a boundary when a page is rendered ahead of time.
    <Suspense fallback={<ReportSkeleton />}>
      <div className="report" key={data.job.id}>
        {'report' in data ? (
          <Readable job={data.job} report={data.report} runAgain={runAgain} />
        ) : (
          <Unreadable job={data.job} message={data.reportError} emails={data.emails} runAgain={runAgain} />
        )}
      </div>
    </Suspense>
  );
}

function Header({ job, children }: { job: Job; children?: ReactNode }) {
  const url = safeHttpUrl(job.url);
  return (
    <div className="band">
      <div className="container hero hero--compact">
        <Crumbs current={siteLabel(job.url)} />
        <div className="head">
      <div>
        <h1>{siteLabel(job.url)}</h1>
        <dl className="head__meta">
          <div>
            <dt>{job.sample ? 'Submitted' : 'Audited'}</dt>
            <dd suppressHydrationWarning>{formatDate(job.createdAt)}</dd>
          </div>
          {job.lead && (
            <div>
              <dt>Contact</dt>
              <dd>
                {job.lead.name}, {job.lead.email}
              </dd>
            </div>
          )}
          <div>
            <dt>Page</dt>
            <dd>
              {url ? (
                <a className="head__page" href={url} target="_blank" rel="noopener noreferrer">
                  Homepage
                </a>
              ) : (
                'Homepage'
              )}
            </dd>
          </div>
        </dl>
      </div>
      {children && <div className="actions">{children}</div>}
        </div>
      </div>
    </div>
  );
}

function Unreadable({
  job,
  message,
  emails,
  runAgain,
}: {
  job: Job;
  message: string;
  emails: EmailFlag[] | null;
  runAgain: ReactNode;
}) {
  const markdown = fileUrl(job.id, 'FULL-AUDIT.md');
  const hasMarkdown = useServed(markdown);
  return (
    <>
      <Header job={job} />
      <div className="container section report-body">
      <EmailWarnings emails={emails} />
      <StatePanel
        level={2}
        tone="error"
        title="This report could not be read"
        actions={
          <>
            {hasMarkdown && (
              <a className="btn btn-secondary" href={markdown} download>
                Download FULL-AUDIT.md
              </a>
            )}
            {runAgain}
          </>
        }
      >
        <p>
          The dashboard cannot show scores or findings for this audit.
          {hasMarkdown && ' The Markdown report may still be complete.'}
          {hasMarkdown === false && ' FULL-AUDIT.md is not available to download.'}
        </p>
        <pre className="cli">{message}</pre>
      </StatePanel>
      </div>
    </>
  );
}

function Readable({ job, report, runAgain }: { job: Job; report: Report; runAgain: ReactNode }) {
  const { view, href } = useReportUrl();
  const gaps = gapLines(report);
  // Why the header's button made no PDF. Shown below the header, where there is room for it.
  const [pdfError, setPdfError] = useState('');

  const panels: Record<Tab, ReactNode> = {
    findings: (
      <>
        <h2 className="visually-hidden">Findings</h2>
        <Findings auditId={job.id} findings={report.findings} emptyAction={runAgain} />
      </>
    ),
    plan: <Plan report={report} />,
    screens: <Screenshots auditId={job.id} gaps={report.gaps} />,
    tracking: <Tracking tracking={report.tracking} />,
    speed: <Speed speed={report.speed} />,
    files: <Files auditId={job.id} report={report} />,
    review: <ReviewNotes review={report.insights?.review ?? null} />,
  };

  return (
    <>
      <Header job={job}>
        <DownloadPdf auditId={job.id} onError={setPdfError} />
        <QueryLink className="btn btn-secondary" href={href({ tab: 'files' })} onClick={showTabs}>
          Report files
        </QueryLink>
        {runAgain}
      </Header>

      <div className="container section report-body">
      {pdfError && (
        <StatePanel level={2} tone="error" title="The PDF was not downloaded">
          <p>{pdfError}</p>
        </StatePanel>
      )}
      {job.sample && (
        <div className="state" role="note">
          <h2>Sample report: no audit was run for {siteLabel(job.url)}</h2>
          <p>
            The scores, findings, screenshots and downloads below come from saved sample data about{' '}
            {siteLabel(job.sample.source)}. Do not send them to anyone as results for {siteLabel(job.url)}. The PDF is
            marked as a sample on every page.
          </p>
        </div>
      )}
      <EmailWarnings emails={report.emails} />

      <BottomLine insights={report.insights} />
      <ScoreSummary job={job} report={report} />
      <FixFirst findings={report.findings} />
      <Categories categories={report.categories} />

      <div className="tabbed">
        <Tabs active={view.tab} href={(tab) => href({ tab })} />
        <section className="panel" id="report-panel" role="tabpanel" aria-labelledby={`report-tab-${view.tab}`}>
          {panels[view.tab]}
        </section>
      </div>

      {/* Outside the tabs on purpose: what was not checked is never hidden. */}
      {gaps.length > 0 && (
        <section className="region gaps" aria-labelledby="report-gaps">
          <h2 id="report-gaps" className="title">
            What this audit could not check
          </h2>
          <ul className="gaps__grid">
            {gaps.map((gap) => (
              <li key={gap} className="card soft">
                {gap}
              </li>
            ))}
          </ul>
        </section>
      )}
      </div>
    </>
  );
}

/** Tabs are links because the open tab lives in the URL. Arrow keys move between them. */
function Tabs({ active, href }: { active: Tab; href: (tab: Tab) => string }) {
  function move(event: KeyboardEvent<HTMLElement>) {
    // From the focused tab, which is ahead of `active` while the URL change is still rendering.
    const at = TABS.findIndex(([key]) => (event.target as HTMLElement).id === `report-tab-${key}`);
    if (at === -1) return;
    const to: Record<string, number> = {
      ArrowLeft: (at + TABS.length - 1) % TABS.length,
      ArrowRight: (at + 1) % TABS.length,
      Home: 0,
      End: TABS.length - 1,
    };
    const next = to[event.key];
    if (next === undefined || event.altKey || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    const key = TABS[next][0];
    go(href(key));
    document.getElementById(`report-tab-${key}`)?.focus();
  }

  return (
    <nav className="tabs" id="report-tabs" role="tablist" aria-label="Report sections" onKeyDown={move}>
      {TABS.map(([key, label]) => (
        <QueryLink
          key={key}
          id={`report-tab-${key}`}
          role="tab"
          href={href(key)}
          aria-selected={key === active}
          aria-controls="report-panel"
          tabIndex={key === active ? 0 : -1}
        >
          {label}
        </QueryLink>
      ))}
    </nav>
  );
}
