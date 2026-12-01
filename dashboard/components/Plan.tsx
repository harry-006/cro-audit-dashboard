import type { Experiment, ExperimentPlan, ResearchPlan, ScoreOutOfTen } from '@/lib/insights';
import type { Finding, Report } from '@/lib/types';
import { follow } from './FixFirst';
import { capitalised, planWording, reachWording, researchTitle, SCORE_NAMES } from './report-logic';
import { QueryLink, useReportUrl } from './report-url';
import { StatePanel } from './StatePanel';
import { Tag } from './Tag';

/** Changes shown before the rest go behind a disclosure. */
const SHOWN = 6;

/** A link that opens a finding on the findings tab. */
function FindingLink({ id, children }: { id: string; children: string }) {
  const { href } = useReportUrl();
  return (
    <QueryLink className="link" href={href({ tab: 'findings', priority: null, finding: id })} onClick={follow}>
      {children}
    </QueryLink>
  );
}

function OutOfTen({ scores }: { scores: ScoreOutOfTen[] }) {
  const missing = Object.entries(SCORE_NAMES)
    .filter(([key]) => !scores.some((score) => score.key === key))
    .map(([, name]) => name.toLowerCase());
  return (
    <section className="region" aria-labelledby="outof-title">
      <h2 id="outof-title" className="title">
        Scores out of 10
      </h2>
      {scores.length === 0 ? (
        <StatePanel title="No scores out of 10">
          <p>The report holds no overall score, speed figures or tracking score to work from.</p>
        </StatePanel>
      ) : (
        <>
          <p className="note">
            A second view of the audit, speed and tracking. These are separate from the scores out of 100 above.
            {missing.length > 0 && ` Not scored out of 10: ${missing.join(', ')}.`}
          </p>
          <ul className="outof">
            {scores.map((score) => {
              const { heading, note } = reachWording(score);
              return (
                <li key={score.key} className="card">
                  <h3>{SCORE_NAMES[score.key]}</h3>
                  <p className="outof__figure">
                    <b>{score.value}</b> out of 10
                  </p>
                  <p className="note">{capitalised(score.basis)}.</p>
                  <p className="label outof__heading">{heading}</p>
                  {score.toReach10.length > 0 && (
                    <ul className="plain">
                      {score.toReach10.map((item, index) => (
                        <li key={index}>
                          {item.findingId ? <FindingLink id={item.findingId}>{item.text}</FindingLink> : item.text}
                        </li>
                      ))}
                    </ul>
                  )}
                  {note && <p className="note">{note}</p>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

/** One proposed change or experiment. Only what was recorded is shown. */
function Entry({ entry, findings }: { entry: Experiment; findings: Finding[] }) {
  const facts: [string, string | null][] = [
    ['Hypothesis', entry.hypothesis],
    ['Change', entry.change],
    ['Metric', entry.metric],
    ['Duration', entry.duration],
    ['Decision rule', entry.decide],
    ['Method', entry.method],
  ];
  const recorded = facts.filter((fact): fact is [string, string] => Boolean(fact[1]));
  const cited = entry.findingIds.flatMap((id) => findings.find((finding) => finding.id === id) ?? []);
  const name = (
    <>
      {entry.id && <span className="f-id">{entry.id}</span>}
      {entry.priority && <Tag word={entry.priority} />}
      <span className="plan__title">{entry.title}</span>
    </>
  );
  if (recorded.length === 0 && entry.steps.length === 0 && cited.length === 0) {
    return <div className="plan__bare">{name}</div>;
  }
  return (
    <details>
      <summary>{name}</summary>
      <dl className="plan__body">
        {recorded.map(([term, value]) => (
          <div key={term}>
            <dt className="label">{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        {entry.steps.length > 0 && (
          <div>
            <dt className="label">Steps</dt>
            <dd>
              <ol className="plain">
                {entry.steps.map((step, index) => (
                  <li key={index}>{step}</li>
                ))}
              </ol>
            </dd>
          </div>
        )}
        {cited.length > 0 && (
          <div>
            <dt className="label">{cited.length === 1 ? 'Finding' : 'Findings'}</dt>
            {cited.map((finding) => (
              <dd key={finding.id}>
                <FindingLink id={finding.id}>{`${finding.id}: ${finding.title}`}</FindingLink>
              </dd>
            ))}
          </div>
        )}
      </dl>
    </details>
  );
}

function Changes({ plan, findings }: { plan: ExperimentPlan | null; findings: Finding[] }) {
  if (!plan) {
    return (
      <section className="region" aria-labelledby="plan-title">
        <h2 id="plan-title" className="title">
          Experiment plan
        </h2>
        <StatePanel title="No experiments or proposed changes">
          <p>None could be read from experiments.json or ACTION-PLAN.md.</p>
        </StatePanel>
      </section>
    );
  }
  const { title, note } = planWording(plan);
  const rows = (entries: Experiment[], from: number) => (
    <ol className="plan__list" start={from + 1}>
      {entries.map((entry, index) => (
        <li key={from + index}>
          <Entry entry={entry} findings={findings} />
        </li>
      ))}
    </ol>
  );
  const rest = plan.experiments.slice(SHOWN);
  return (
    <section className="region" aria-labelledby="plan-title">
      <div className="region__head">
        <h2 id="plan-title" className="title">
          {title}
        </h2>
        <p className="note">{plan.experiments.length} listed. Open one to read it.</p>
      </div>
      {note && <p className="note">{note}</p>}
      <div className="card plan">
        {rows(plan.experiments.slice(0, SHOWN), 0)}
        {rest.length > 0 && (
          <details className="plan__more">
            <summary>
              The other {rest.length} of {plan.experiments.length}
            </summary>
            {rows(rest, SHOWN)}
          </details>
        )}
      </div>
    </section>
  );
}

function Research({ research, verdict }: { research: ResearchPlan | null; verdict: string }) {
  return (
    <section className="region" aria-labelledby="research-title">
      <h2 id="research-title" className="title">
        {research ? researchTitle(research, verdict) : 'How to check results with low traffic'}
      </h2>
      {research ? (
        <ul className="research">
          {research.items.map((item, index) => (
            <li key={index} className="card soft">
              <p>
                {item.title && <strong>{item.title}: </strong>}
                {item.text}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <StatePanel title="No research steps">
          <p>None could be read from ACTION-PLAN.md.</p>
        </StatePanel>
      )}
    </section>
  );
}

/** Scores out of 10, the experiment plan and how to check results without an A/B test. */
export function Plan({ report }: { report: Pick<Report, 'findings' | 'readiness' | 'insights'> }) {
  const { insights, findings, readiness } = report;
  return (
    <>
      <OutOfTen scores={insights?.scores ?? []} />
      <Changes plan={insights?.experimentPlan ?? null} findings={findings} />
      <Research research={insights?.research ?? null} verdict={readiness.verdict} />
    </>
  );
}
