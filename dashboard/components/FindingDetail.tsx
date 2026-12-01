'use client';

import { useState, type Ref } from 'react';
import type { Finding } from '@/lib/types';
import { fileUrl, servedImage, skepticText } from './report-logic';
import { QueryLink } from './report-url';
import { Tag } from './Tag';

function Evidence({ auditId, name }: { auditId: string; name: string }) {
  const [failed, setFailed] = useState(false);
  const image = servedImage(name);
  if (!image || failed) {
    return <p className="note">There is no screenshot for this finding. The evidence text is all there is.</p>;
  }
  const src = fileUrl(auditId, name);
  return (
    <figure className="shot">
      {/* A phone capture is taller than the card, so its frame scrolls and can take focus. */}
      <div
        className={`shot__view shot__view--${image.shape}`}
        tabIndex={image.shape === 'phone' ? 0 : undefined}
        role={image.shape === 'phone' ? 'group' : undefined}
        aria-label={image.shape === 'phone' ? 'Evidence screenshot, scrollable' : undefined}
      >
        {/* A local file of unknown height: next/image would add nothing here. */}
        <img
          src={src}
          width={image.width}
          height={image.height}
          loading="lazy"
          alt={`Screenshot cited as evidence, ${name}`}
          onError={() => setFailed(true)}
        />
      </div>
      <figcaption>
        <code>{name}</code>
        <a className="link" href={src} target="_blank" rel="noopener noreferrer">
          Open full image
        </a>
      </figcaption>
    </figure>
  );
}

type Props = {
  auditId: string;
  finding: Finding;
  backHref: string;
  ref?: Ref<HTMLElement>;
};

export function FindingDetail({ auditId, finding, backHref, ref }: Props) {
  return (
    <aside className="detail" aria-labelledby="finding-title" ref={ref}>
      <QueryLink className="text-link detail__back" href={backHref}>
        Back to findings
      </QueryLink>
      <div className="card raised">
        <div className="detail__tags">
          <Tag word={finding.priority} />
          <span className="f-id">{finding.id}</span>
        </div>
        <h3 id="finding-title" tabIndex={-1}>
          {finding.title}
        </h3>
        <dl className="meta">
          <div>
            <dt>Category</dt>
            <dd>{finding.category || 'Not recorded'}</dd>
          </div>
          <div>
            <dt>Effort</dt>
            <dd>{finding.effort || 'Not recorded'}</dd>
          </div>
          <div>
            <dt>Sceptic</dt>
            <dd>{skepticText(finding.skeptic_verdict)}</dd>
          </div>
        </dl>
      </div>
      <section className="card">
        <h4 className="label">Problem</h4>
        <p>{finding.problem || 'Not recorded.'}</p>
      </section>
      <section className="card">
        <h4 className="label">Why it costs sales</h4>
        <p>{finding.why_it_costs_sales || 'Not recorded.'}</p>
      </section>
      <section className="card soft">
        <h4 className="label">Fix</h4>
        <p>{finding.fix || 'Not recorded.'}</p>
      </section>
      <section className="card">
        <h4 className="label">Evidence</h4>
        <p>{finding.evidence || 'Not recorded.'}</p>
        <Evidence key={finding.evidence_image} auditId={auditId} name={finding.evidence_image} />
      </section>
    </aside>
  );
}
