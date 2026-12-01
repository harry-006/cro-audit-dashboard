'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import type { Finding } from '@/lib/types';
import { FindingDetail } from './FindingDetail';
import { countPriority, PRIORITIES, selectFindings } from './report-logic';
import { QueryLink, useReportUrl } from './report-url';
import { StatePanel } from './StatePanel';
import { Tag } from './Tag';

/** The breakpoint in report.css where the detail takes the place of the list. */
const NARROW = '(max-width: 60rem)';

type Props = {
  auditId: string;
  findings: Finding[];
  /** The action offered when the report has no findings at all. */
  emptyAction?: ReactNode;
};

export function Findings({ auditId, findings, emptyAction }: Props) {
  const { view, href } = useReportUrl();
  const { visible, selected, drilled } = selectFindings(findings, view);
  const drilledId = drilled ? selected!.id : null;
  const list = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLElement>(null);
  const previous = useRef({ drilledId, priority: view.priority });

  // On a narrow screen opening a finding swaps the view, so focus and scroll follow it.
  useEffect(() => {
    const from = previous.current;
    previous.current = { drilledId, priority: view.priority };
    if (from.drilledId === drilledId || !window.matchMedia(NARROW).matches) return;
    if (drilledId !== null) {
      detail.current?.querySelector('h3')?.focus({ preventScroll: true });
      detail.current?.scrollIntoView({ block: 'start' });
    } else if (from.priority === view.priority) {
      // Back from a finding to the same list: return to its row. A filter click stays put.
      const links = list.current?.querySelectorAll<HTMLAnchorElement>('a[data-finding]') ?? [];
      const link = [...links].find((a) => a.dataset.finding === from.drilledId);
      link?.focus({ preventScroll: true });
      link?.scrollIntoView({ block: 'center' });
    }
  }, [drilledId, view.priority]);

  if (findings.length === 0) {
    return (
      <StatePanel title="No findings in this report" actions={emptyAction}>
        <p>
          findings.json has an empty list. That usually means the analysis stopped early rather than the page being
          perfect. Check the gaps below or run the audit again.
        </p>
      </StatePanel>
    );
  }

  const filters = [
    { priority: null, label: 'All', count: findings.length },
    ...PRIORITIES.map((priority) => ({ priority, label: priority, count: countPriority(findings, priority) })),
  ];

  return (
    <>
      <nav className="filter" aria-label="Filter by priority">
        {filters.map(({ priority, label, count }) => (
          <QueryLink
            key={label}
            href={href({ priority, finding: null })}
            aria-current={view.priority === priority ? 'true' : undefined}
          >
            {label} <span className="num">{count}</span>
          </QueryLink>
        ))}
      </nav>

      {selected === null ? (
        <StatePanel
          title={`No ${view.priority?.toLowerCase()} findings`}
          actions={
            <QueryLink className="text-link" href={href({ priority: null, finding: null })}>
              Show all findings
            </QueryLink>
          }
        >
          <p>The audit found nothing at this priority. Other priorities still have findings.</p>
        </StatePanel>
      ) : (
        <div className={drilled ? 'ledger is-drilled' : 'ledger'}>
          <div className="card ledger__list" ref={list}>
            <table className="table table--stack">
              <thead>
                <tr>
                  <th scope="col">Priority</th>
                  <th scope="col">Finding</th>
                  <th scope="col">Category</th>
                  <th scope="col">Effort</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((finding) => (
                  <tr key={finding.id} data-selected={finding.id === selected.id || undefined}>
                    <td>
                      <Tag word={finding.priority} />
                    </td>
                    <td>
                      <QueryLink
                        className="f-title"
                        data-finding={finding.id}
                        href={href({ finding: finding.id })}
                        aria-current={finding.id === selected.id ? 'true' : undefined}
                      >
                        {finding.title}
                      </QueryLink>
                      <span className="f-id">{finding.id}</span>
                    </td>
                    <td className="muted" data-label="Category">
                      {finding.category}
                    </td>
                    <td className="muted cell-end" data-label="Effort">
                      {finding.effort}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* The key resets the card's scroll position and image state for each finding. */}
          <FindingDetail
            key={selected.id}
            ref={detail}
            auditId={auditId}
            finding={selected}
            backHref={href({ finding: null })}
          />
        </div>
      )}
    </>
  );
}
