import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executePreviewAuditLogRetention } from '../../../application/systemConfig/previewAuditLogRetention/executePreviewAuditLogRetention';
import { mapResultToHttp } from '../../_shared/mapResultToHttp';

app.http('previewAuditLogRetention', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'platform/config/audit-log-retention-preview',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const result = await executePreviewAuditLogRetention(request.query.get('days'), request);
    return mapResultToHttp(result);
  },
});
