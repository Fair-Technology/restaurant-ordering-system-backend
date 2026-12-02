import { ContentReportCategory, ContentReportStatus } from '../../../domain/contentReport/ContentReport';

export interface SubmitContentReportBody {
  category: ContentReportCategory;
  reason: string;
  contentUrl?: string;
  reporterName?: string;
  reporterEmail?: string;
  /** Honeypot: the real storefront form never renders or fills this field. Any non-blank
   *  value here marks the submission as automated; the request is accepted-looking but
   *  silently dropped (see executeSubmitContentReport). */
  website?: string;
  /** ISO timestamp the storefront captured when the report form mounted. Used only to
   *  reject too-fast (bot) submissions; absent is treated as neutral, not suspicious
   *  (covers direct/legacy API callers that never fill this). */
  formRenderedAt?: string;
}

export interface SubmitContentReportResultDto {
  reportId: string;
  status: ContentReportStatus;
  receivedAt: string;
}
