export type Step =
  | 'queued'
  | 'crawl'
  | 'capture'
  | 'tracking'
  | 'analysis'
  | 'validate'
  | 'done'
  | 'failed';

export type Job = {
  id: string;
  url: string;
  createdAt: string;
  step: Step;
  error?: string;
  conversions?: number;
  cvr?: number;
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

export type Report = {
  score: number | null;
  rating: string | null;
  /** Weights come from scoring.md, rescaled when a category is missing. */
  categories: { name: string; score: number; weight: number }[];
  readiness: { verdict: string; baseline: string };
  findings: Finding[];
  tracking: Tracking;
  speed: unknown;
  gaps: string[];
};
