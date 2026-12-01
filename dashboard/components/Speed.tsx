import type { Speed as SpeedData } from '@/lib/types';
import { parseMeasure, sentenceCase } from './report-logic';
import { StatePanel } from './StatePanel';

const LAB = [
  ['LCP', 'Largest contentful paint'],
  ['CLS', 'Layout shift'],
  ['TBT', 'Total blocking time'],
] as const;

function Lab({ label, text }: { label: string; text: string | undefined }) {
  const measure = text ? parseMeasure(text) : null;
  return (
    <div className="card">
      <dt className="label">{label}</dt>
      {measure?.value ? (
        <>
          <dd>
            {measure.value}
            {measure.unit && <small>&nbsp;{measure.unit}</small>}
          </dd>
          {measure.rating && <dd className="stats__rating">{measure.rating}</dd>}
        </>
      ) : (
        <dd className="absent">Not measured</dd>
      )}
    </div>
  );
}

function RealUsers({ speed }: { speed: SpeedData }) {
  return (
    <div className="card">
      <dt className="label">Real-user data</dt>
      {speed.field_data ? (
        <dd className="field-data">
          <ul>
            {Object.entries(speed.field_data).map(([name, metric]) => (
              <li key={name}>
                <span>{name}</span>
                <span className="elapsed">
                  {metric.p75.toLocaleString('en-US')}
                  {metric.unit && ` ${metric.unit}`}
                </span>
                {metric.rating && <span className="muted">{sentenceCase(metric.rating)}</span>}
              </li>
            ))}
          </ul>
          <p>
            75th percentile
            {speed.field_data_scope === 'origin' && ', whole site'}
            {speed.field_data_scope === 'url' && ', this page'}
          </p>
        </dd>
      ) : (
        <dd className="absent">Not available</dd>
      )}
    </div>
  );
}

export function Speed({ speed }: { speed: SpeedData | null }) {
  if (!speed) {
    return (
      <>
        <h2>Homepage speed</h2>
        <StatePanel title="Speed was not measured">
          <p>The capture saved no speed figures for this page, so there is nothing to show.</p>
        </StatePanel>
      </>
    );
  }
  const local = speed.source.startsWith('local-lab');
  return (
    <>
      <h2>Homepage speed, one lab run</h2>
      <dl className="statrow stats">
        {LAB.map(([key, label]) => (
          <Lab key={key} label={label} text={speed.lab[key]} />
        ))}
        <RealUsers speed={speed} />
      </dl>
      <p className="note">
        Lab figures come from one {speed.strategy === 'mobile' || speed.strategy === 'desktop' ? `${speed.strategy} ` : ''}
        load{local ? ' on this Mac' : ''}. They vary between runs and are not what visitors measure.
      </p>
      {speed.source && <p className="note">Source: {speed.source}</p>}
    </>
  );
}
