'use client';

import { useEffect, useState } from 'react';
import type { Job } from '@/lib/types';
import { elapsed, stepStates } from './audit-client';
import { Crumbs } from './Crumbs';
import { formatDate, siteLabel } from './report-logic';

export function JobHeader({ job, running }: { job: Job; running?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);

  return (
    <div className="band">
      <div className="container hero hero--compact">
        <Crumbs current={siteLabel(job.url)} />
        <div className="head">
      <div>
        <h1>{siteLabel(job.url)}</h1>
        <dl className="head__meta">
          <div>
            <dt>Started</dt>
            <dd>{formatDate(job.createdAt)}</dd>
          </div>
          {running && (
            <div>
              <dt>Elapsed</dt>
              <dd className="elapsed">{elapsed(job.createdAt, now)}</dd>
            </div>
          )}
          {job.lead && (
            <div>
              <dt>Contact</dt>
              <dd>
                {job.lead.name}, {job.lead.email}
              </dd>
            </div>
          )}
          <div>
            <dt>Traffic numbers</dt>
            <dd>{job.conversions === undefined ? 'Not given' : 'Given'}</dd>
          </div>
        </dl>
      </div>
        </div>
      </div>
    </div>
  );
}

const STATE_WORDS = { done: 'Done', current: 'Running', waiting: 'Waiting' };

export function Progress({ job }: { job: Job }) {
  return (
    <>
      <JobHeader job={job} running />
      <section className="container section" aria-labelledby="steps">
        <div className="region__head">
          <h2 id="steps">Steps.</h2>
          <p className="note">Updates every 3 seconds. Closing this page does not stop the audit.</p>
        </div>
        <ol className="card steps">
          {stepStates(job.step).map((entry) => (
            <li
              key={entry.step}
              className={`step step--${entry.state}`}
              aria-current={entry.state === 'current' ? 'step' : undefined}
            >
              <span className="step__mark" aria-hidden="true">
                {entry.state === 'current' && <span className="spinner" />}
                {entry.state === 'done' && (
                  <svg viewBox="0 0 16 16">
                    <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" />
                  </svg>
                )}
              </span>
              <div>
                <div className="step__name">{entry.name}</div>
                <div className="step__desc">{entry.detail}</div>
              </div>
              <div className="step__state">{STATE_WORDS[entry.state]}</div>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
