import '@/styles/report.css';

/** The loading state of the report, for use while the audit is being fetched. */
export function ReportSkeleton() {
  return (
    <div className="report">
      <div className="band" aria-hidden="true">
        <div className="container hero hero--compact">
          <span className="skel skel--w25" />
          <span className="skel skel--figure skel--w40" />
        </div>
      </div>
      <div className="container section report-body" aria-hidden="true">
        <div className="card">
          <span className="skel skel--w25" />
          <span className="skel skel--w80" />
          <span className="skel skel--w60" />
        </div>
        <div className="glance">
          <div className="card glance__score">
            <span className="skel skel--w40" />
            <span className="skel skel--figure skel--w60" />
            <span className="skel skel--w80" />
          </div>
          <div className="glance__side">
            <ul className="counts">
              {[1, 2, 3, 4].map((index) => (
                <li key={index}>
                  <div className="card counts__tile">
                    <span className="skel skel--w60" />
                    <span className="skel skel--figure skel--w40" />
                  </div>
                </li>
              ))}
            </ul>
            <div className="facts">
              {[1, 2, 3].map((index) => (
                <div key={index} className="card">
                  <span className="skel skel--w60" />
                  <span className="skel skel--figure skel--w80" />
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="first">
          {[1, 2, 3].map((index) => (
            <div key={index} className="card">
              <span className="skel skel--w25" />
              <span className="skel skel--w80" />
              <span className="skel skel--w60" />
            </div>
          ))}
        </div>
      </div>
      <p className="visually-hidden" role="status">
        Loading the report
      </p>
    </div>
  );
}
