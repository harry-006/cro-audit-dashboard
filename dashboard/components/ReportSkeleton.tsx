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
        <div className="statrow">
          {[1, 2, 3, 4].map((index) => (
            <span key={index} className="skel skel--figure skel--w60" />
          ))}
        </div>
        <div className="figure bars">
          {['w80', 'w60', 'w80', 'w40', 'w60', 'w80', 'w25'].map((width, index) => (
            <span key={index} className={`skel skel--${width}`} />
          ))}
        </div>
      </div>
      <p className="visually-hidden" role="status">
        Loading the report
      </p>
    </div>
  );
}
