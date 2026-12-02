/**
 * Notice-and-action: a report of illegal content on a storefront, and the platform's
 * recorded decision on it. See SPECS §15 ("Notice-and-action").
 */
export type ContentReportCategory =
  | 'illegal_goods'
  | 'fraud_or_scam'
  | 'hate_or_harassment'
  | 'copyright_or_trademark'
  | 'personal_data'
  | 'other';

export const CONTENT_REPORT_CATEGORIES: readonly ContentReportCategory[] = [
  'illegal_goods',
  'fraud_or_scam',
  'hate_or_harassment',
  'copyright_or_trademark',
  'personal_data',
  'other',
];

export function isContentReportCategory(value: unknown): value is ContentReportCategory {
  return typeof value === 'string' && (CONTENT_REPORT_CATEGORIES as readonly string[]).includes(value);
}

export type ContentReportStatus = 'received' | 'actioned' | 'dismissed';

export interface ContentReportDecision {
  decision: 'actioned' | 'dismissed';
  reason: string; // why the platform decided that
  decidedBy: string; // platform operator id (Entra oid)
  decidedAt: string; // ISO
  decidedByLabel?: string; // resolved at read time (see resolveContentReportDecisionLabels); never persisted
  decidedByDeleted?: boolean; // ALWAYS false: decidedBy is a platform-operator Entra oid, never a deletable user account; kept for API compatibility. An unresolved (not-yet-cached) operator id is labelled "Platform operator", not "Deleted account".
}

export interface ContentReport {
  id: string; // UUID; Cosmos item id and partition key
  shopId: string;
  shopSlug: string; // captured at receipt, so the console can name the storefront later
  shopName: string; // captured at receipt
  category: ContentReportCategory;
  reason: string; // the reporter's own words — what and why it is illegal
  contentUrl?: string; // optional: which page/listing on the storefront
  reporterName?: string; // optional; anonymous reports are allowed
  reporterEmail?: string; // optional
  reasonHash?: string; // sha256 of normalizeContentReportReason(reason); duplicate-detection key only, never returned by the public API
  ipHash?: string; // sha256 of the reporter's IP; abuse-detection only, never returned by the public API
  status: ContentReportStatus;
  receivedAt: string; // ISO
  decision?: ContentReportDecision;
}

export const CONTENT_REPORT_REASON_MAX_LENGTH = 4000;
export const CONTENT_REPORT_URL_MAX_LENGTH = 500;
export const CONTENT_REPORT_DECISION_REASON_MAX_LENGTH = 2000;
export const CONTENT_REPORTER_NAME_MAX_LENGTH = 200;
export const CONTENT_REPORTER_EMAIL_MAX_LENGTH = 254;
export const CONTENT_REPORT_RATE_LIMIT_MAX = 5; // max reports per ipHash in the window below
export const CONTENT_REPORT_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour, global across shops

// Per-shop and platform-wide caps, same 1h window as the per-IP limit above (reuses
// CONTENT_REPORT_RATE_LIMIT_WINDOW_MS). These are IP-independent, so unlike the per-IP
// check they are NOT skipped in local dev / when there is no client IP.
export const CONTENT_REPORT_SHOP_RATE_LIMIT_MAX = 20; // max new reports per shop per hour
export const CONTENT_REPORT_GLOBAL_RATE_LIMIT_MAX = 500; // max new reports platform-wide per hour

// Exact/near-exact duplicate suppression: same shop + category + normalised reason within this window
// answers success with the existing receipt and writes nothing new.
export const CONTENT_REPORT_DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000; // 24h

// Anti-bot, invisible to honest users: the storefront form must have been open at least this
// long before submit. Soft signal only (a client can lie about formRenderedAt) — real protection
// is the caps above plus the honeypot; this just raises the bar for naive bots driving the real form.
export const CONTENT_REPORT_MIN_FILL_TIME_MS = 1500;

/** Trim, lower-case, collapse internal whitespace — the key used for duplicate detection. */
export function normalizeContentReportReason(reason: string): string {
  return reason.trim().toLowerCase().replace(/\s+/g, ' ');
}
