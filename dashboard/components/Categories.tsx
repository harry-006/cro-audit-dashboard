import type { CSSProperties } from 'react';
import type { Report } from '@/lib/types';
import { categoryRows } from './report-logic';
import { StatePanel } from './StatePanel';

export function Categories({ categories }: { categories: Report['categories'] }) {
  const rows = categoryRows(categories);
  if (rows.length === 0) {
    return (
      <StatePanel title="No category scores">
        <p>findings.json recorded no score for any category, so there is nothing to compare.</p>
      </StatePanel>
    );
  }
  const missing = rows.filter((row) => row.score === null).map((row) => row.name);
  // The kit allows one highlight per figure: the category to look at first.
  const lowest = rows.reduce<(typeof rows)[number] | null>(
    (low, row) => (row.score !== null && (low === null || row.score < low.score!) ? row : low),
    null,
  );
  const rounded = rows.some((row) => !Number.isInteger(row.weight));
  return (
    <figure className="figure bars">
      <div role="table" aria-label="Category scores" className="bars__table">
        <div className="bars__head" role="row">
          <span role="columnheader">Category</span>
          <span role="columnheader">
            <span className="visually-hidden">Bar</span>
          </span>
          <span role="columnheader">Score</span>
          <span role="columnheader">Weight</span>
        </div>
        {rows.map((row) => (
          <div
            key={row.name}
            className={row.score === null ? 'bar bar--missing' : row === lowest ? 'bar bar--lowest' : 'bar'}
            role="row"
            style={{ '--v': row.score ?? 0 } as CSSProperties}
          >
            <span role="cell">{row.name}</span>
            <span className="bar__track" role="cell" aria-hidden="true">
              {row.score !== null && <i className="bar__fill" />}
            </span>
            <span className="num" role="cell">
              {row.score ?? 'None'}
            </span>
            <span className="num num--w" role="cell">
              {Math.round(row.weight)}%
            </span>
          </div>
        ))}
      </div>
      <figcaption className="bars__foot">
        {missing.length === 0
          ? 'Scores out of 100. Bars start at zero.'
          : `Not scored: ${missing.join(', ')}. The other weights were rescaled to total 100%.`}
        {rounded && ' Weights are shown rounded.'}
        {lowest && ` Highlighted: ${lowest.name}, the lowest score.`}
      </figcaption>
    </figure>
  );
}
