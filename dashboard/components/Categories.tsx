import type { CSSProperties } from 'react';
import type { Report } from '@/lib/types';
import { categoryRows, lowestCategory } from './report-logic';
import { StatePanel } from './StatePanel';

/** One box per category, with its score, a bar from zero and its weight. */
export function Categories({ categories }: { categories: Report['categories'] }) {
  const rows = categoryRows(categories);
  const missing = rows.filter((row) => row.score === null).map((row) => row.name);
  const lowest = lowestCategory(rows);
  const rounded = rows.some((row) => !Number.isInteger(row.weight));
  return (
    <section className="region" aria-labelledby="categories-title">
      <h2 id="categories-title" className="title">
        Category scores
      </h2>
      {rows.length === 0 ? (
        <StatePanel title="No category scores">
          <p>findings.json recorded no score for any category, so there is nothing to compare.</p>
        </StatePanel>
      ) : (
        <figure className="cats">
          <ul className="cats__grid">
            {rows.map((row) => (
              <li
                key={row.name}
                className={
                  row.score === null ? 'card cat cat--missing' : row === lowest ? 'card cat cat--lowest' : 'card cat'
                }
                style={{ '--v': row.score ?? 0 } as CSSProperties}
              >
                <span className="label">{row.name}</span>
                {row.score === null ? (
                  <span className="cat__none">Not scored</span>
                ) : (
                  <span className="cat__score">
                    <b>{row.score}</b>
                    <span className="visually-hidden"> out of </span>
                    <small aria-hidden="true">/</small>
                    <small>100</small>
                  </span>
                )}
                <span className="cat__track" aria-hidden="true">
                  {row.score !== null && <i className="cat__fill" />}
                </span>
                {row.score !== null && <span className="cat__weight">Weight {Math.round(row.weight)}%</span>}
                {row === lowest && <span className="chip white cat__flag">Lowest</span>}
              </li>
            ))}
          </ul>
          <figcaption className="note">
            {missing.length === 0
              ? 'Scores out of 100. Bars start at zero.'
              : `Not scored: ${missing.join(', ')}. The other weights were rescaled to total 100%.`}
            {rounded && ' Weights are shown rounded.'}
            {lowest && ` Highlighted: ${lowest.name}, the lowest score.`}
          </figcaption>
        </figure>
      )}
    </section>
  );
}
