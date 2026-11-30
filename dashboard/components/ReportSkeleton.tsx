import '@/styles/report.css';

/** The loading state of the report, for use while the audit is being fetched. */
export function ReportSkeleton() {
  return (
    <div className="report">
      <div className="summary" aria-hidden="true">
        <div className="score">
          <span className="skel skel--figure skel--w40" />
          <span className="skel skel--w60" />
          <span className="skel skel--w80" />
        </div>
        <div className="bars">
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
