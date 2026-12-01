import type { Insights } from '@/lib/insights';
import { splitBottomLine } from './report-logic';

/** The audit's own conclusion and what it says to do first. Nothing is shown when it gave neither. */
export function BottomLine({ insights }: { insights: Insights | undefined }) {
  const { paragraphs, nextStep } = splitBottomLine(insights);
  if (paragraphs.length === 0 && !nextStep) return null;
  const both = paragraphs.length > 0 && nextStep !== null;
  return (
    <section className="region" aria-labelledby="bottom-title">
      <h2 id="bottom-title" className="title">
        {paragraphs.length > 0 ? 'Bottom line' : 'Next step'}
      </h2>
      <div className={both ? 'summary summary--pair' : 'summary'}>
        {paragraphs.length > 0 && (
          <div className="card raised summary__line">
            {paragraphs.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
          </div>
        )}
        {nextStep && (
          <div className="card soft summary__next">
            {paragraphs.length > 0 && <h3 className="label">Next step</h3>}
            <p>{nextStep}</p>
          </div>
        )}
      </div>
    </section>
  );
}
