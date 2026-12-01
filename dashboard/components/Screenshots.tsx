'use client';

import { useState } from 'react';
import { fileUrl, isNotCaptured, servedImage } from './report-logic';
import { StatePanel } from './StatePanel';
import { useServed } from './use-served';

type CaptureProps = {
  auditId: string;
  name: string;
  /** Full-length version, opened instead of the first screen when it exists. */
  full?: string;
  missing: boolean;
  label: 'Desktop' | 'Phone';
};

function Capture({ auditId, name, full, missing, label }: CaptureProps) {
  const [failed, setFailed] = useState(false);
  if (missing || failed) {
    return (
      <StatePanel title={`No ${label.toLowerCase()} screenshot`}>
        <p>
          The capture did not save <code>{name}</code>, so {label.toLowerCase()} findings have their text evidence only.
        </p>
      </StatePanel>
    );
  }
  const { shape, width, height } = servedImage(name)!;
  const opens = full ?? fileUrl(auditId, name);
  const action = full ? 'Open the full-length capture' : 'Open full size';
  return (
    <figure className={`card shot shot--${shape}`}>
      <a className="shot__open" href={opens} target="_blank" rel="noopener noreferrer">
        <img
          src={fileUrl(auditId, name)}
          width={width}
          height={height}
          alt={`${label} capture of the homepage, first screen`}
          onError={() => setFailed(true)}
        />
        <span className="visually-hidden">{action} in a new tab</span>
      </a>
      <figcaption>
        <span>{label}, first screen</span>
        <a className="link" href={opens} target="_blank" rel="noopener noreferrer">
          {action}
        </a>
      </figcaption>
    </figure>
  );
}

export function Screenshots({ auditId, gaps }: { auditId: string; gaps: string[] }) {
  const fullUrl = fileUrl(auditId, 'pages/home/mobile-full.png');
  const noPhone = isNotCaptured(gaps, 'pages/home/mobile.png');
  const hasFull = useServed(noPhone ? null : fullUrl);
  return (
    <>
      <h2>Homepage as captured</h2>
      <div className="shots">
        <Capture
          auditId={auditId}
          name="pages/home/desktop.png"
          label="Desktop"
          missing={isNotCaptured(gaps, 'pages/home/desktop.png')}
        />
        <Capture
          auditId={auditId}
          name="pages/home/mobile.png"
          label="Phone"
          full={hasFull ? fullUrl : undefined}
          missing={noPhone}
        />
      </div>
    </>
  );
}
