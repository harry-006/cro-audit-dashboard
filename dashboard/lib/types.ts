import type { Insights } from './insights';

export type Step =
  | 'queued'
  | 'crawl'
  | 'capture'
  | 'tracking'
  | 'analysis'
  | 'validate'
  | 'done'
  | 'failed';

/** Who asked for the audit, from the form. */
export type Lead = { name: string; email: string };

export type Job = {
  id: string;
  url: string;
  createdAt: string;
  step: Step;
  error?: string;
  conversions?: number;
  cvr?: number;
  lead?: Lead;
  /** Which emails to the lead have been sent (each goes out at most once). */
  emailed?: { received?: boolean; done?: boolean; failed?: boolean };
  /** Set when the report is sample data: `source` is the site it really describes. */
  sample?: { source: string };
};

export type Finding = {
  id: string;
  title: string;
  priority: string;
  page: string;
  category: string;
  problem: string;
  evidence: string;
  /** Relative to the audit folder; empty when there is no screenshot. */
  evidence_image: string;
  why_it_costs_sales: string;
  fix: string;
  effort: string;
  skeptic_verdict: string;
  sources: string[];
};

export type Tracking = {
  has_analytics: boolean;
  tools: { vendor: string; ids: string[] }[];
  /** Raw inventory: the skeptic does not review these. */
  issues: { severity: string; page: string; issue: string; detail: string }[];
  access_requests: string[];
};

/** From pages/home/speed.json. Absent values stay absent: never read them as zero. */
export type Speed = {
  source: string;
  strategy: string;
  performance_score: number | null;
  /** Real-user data; null when there is none. */
  field_data: Record<string, { p75: number; unit: string; rating: string | null }> | null;
  field_data_scope: string | null;
  /** Display strings from the script, keyed LCP, CLS, TBT and so on. */
  lab: Record<string, string>;
};

/** An email address found in a file the dashboard shows or offers for download. */
export type EmailFlag = {
  /** Lower case. */
  address: string;
  files: string[];
  /** Also found in the captured page, so probably a contact address quoted from the site. */
  onSite: boolean;
};

export type Report = {
  score: number | null;
  rating: string | null;
  /** Weights are percentages from scoring.md, rescaled when a category is missing. */
  categories: { name: string; score: number; weight: number }[];
  /** Empty strings when the audit did not record them. */
  readiness: { verdict: string; baseline: string };
  findings: Finding[];
  /** Null means tracking was not checked, which is not the same as finding no analytics. */
  tracking: Tracking | null;
  speed: Speed | null;
  gaps: string[];
  emails: EmailFlag[];
  /** Bottom line, experiments, research plan, scores out of 10 and review summary. `readReport` always sets it. */
  insights?: Insights;
};
