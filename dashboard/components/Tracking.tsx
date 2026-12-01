import type { Report } from '@/lib/types';
import { safeHttpUrl } from './report-logic';
import { StatePanel } from './StatePanel';
import { Tag } from './Tag';

/** Where an issue was seen: a link only when it is a web address. */
function Where({ page }: { page: string }) {
  if (!page) return null;
  if (page === 'site') return <span className="issue__where">Across the site</span>;
  const url = safeHttpUrl(page);
  return (
    <span className="issue__where">
      {url ? (
        <a className="link" href={url} target="_blank" rel="noopener noreferrer">
          {page}
        </a>
      ) : (
        page
      )}
    </span>
  );
}

export function Tracking({ tracking }: { tracking: Report['tracking'] }) {
  if (!tracking) {
    return (
      <>
        <h2>What fires on the homepage</h2>
        <StatePanel title="Tracking was not checked">
          <p>
            The audit has no usable tracking inventory. This does not mean the page has no analytics; it was not
            measured.
          </p>
        </StatePanel>
      </>
    );
  }
  const { has_analytics, tools, issues, access_requests } = tracking;
  return (
    <>
      <h2>What fires on the homepage</h2>
      {!has_analytics && (
        <StatePanel title="No analytics found on the homepage">
          <p>No analytics tool was seen loading, so visits and conversions may not be recorded.</p>
        </StatePanel>
      )}
      <div className="split">
        <div className="stack">
          <div className="card">
            <h3>Tools seen</h3>
            {tools.length > 0 ? (
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Tool</th>
                    <th scope="col">ID</th>
                  </tr>
                </thead>
                <tbody>
                  {tools.map((tool, index) => (
                    <tr key={index}>
                      <td>{tool.vendor}</td>
                      <td>
                        {tool.ids.length > 0 ? (
                          <span className="tool-ids">{tool.ids.join(', ')}</span>
                        ) : (
                          <span className="muted">No ID seen</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="note">The inventory lists no tools.</p>
            )}
            <p className="note">The audit sees which tags load, not the numbers behind them.</p>
          </div>
          <div className="card">
            <h3>Access to ask for</h3>
            {access_requests.length > 0 ? (
              <ul className="plain">
                {access_requests.map((request, index) => (
                  <li key={index}>{request}</li>
                ))}
              </ul>
            ) : (
              <p className="note">Nothing is listed.</p>
            )}
          </div>
        </div>
        <div className="card">
          <div className="region__head">
            <h3>Issues</h3>
            <p className="note">Raw inventory, not reviewed</p>
          </div>
          {issues.length > 0 ? (
            <ul className="issues">
              {issues.map((issue, index) => (
                <li key={index}>
                  <Tag word={issue.severity} />
                  <div>
                    <p>{issue.detail || issue.issue}</p>
                    <Where page={issue.page} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="note">The inventory lists no issues.</p>
          )}
        </div>
      </div>
    </>
  );
}
