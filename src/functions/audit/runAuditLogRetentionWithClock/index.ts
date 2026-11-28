import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeRunAuditLogRetentionWithClock } from '../../../application/audit/retention/executeRunAuditLogRetentionWithClock';
import { mapResultToHttp } from '../../_shared/mapResultToHttp';
import { internalServerError } from '../../_shared/internalServerError';
import { ROUTE_ABSENT, testClockRoutesEnabled } from '../../_shared/testClockRoutes';

// Fires the activity-log sweep on demand with a chosen clock; exists only where
// ENABLE_TEST_CLOCK_ROUTES=true (dev), and is left out of the OpenAPI spec (scripts/generate-openapi.js).
if (testClockRoutesEnabled()) {
  app.http('runAuditLogRetentionWithClock', {
    methods: ['POST'],
    authLevel: 'anonymous',
    route: 'platform/test-clock/retention/audit-logs',
    handler: runAuditLogRetentionWithClockHandler,
  });
}

export async function runAuditLogRetentionWithClockHandler(request: HttpRequest): Promise<HttpResponseInit> {
  if (!testClockRoutesEnabled()) return { ...ROUTE_ABSENT };
  try {
    const body = (await request.json().catch(() => null)) as { now?: unknown; onlyPartitionKeys?: unknown } | null;
    const ok = body && typeof body === 'object';
    const result = await executeRunAuditLogRetentionWithClock(
      { now: ok ? body.now : undefined, onlyPartitionKeys: ok ? body.onlyPartitionKeys : undefined },
      request,
    );
    return mapResultToHttp(result);
  } catch (error) {
    return internalServerError('runAuditLogRetentionWithClock', error);
  }
}
