import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeGetPlatformTermsDocument } from '../../../application/legal/getPlatformTermsDocument/executeGetPlatformTermsDocument';
import { mapResultToHttp } from '../../_shared/mapResultToHttp';

app.http('getPlatformTermsDocument', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'legal/platform-terms',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const result = await executeGetPlatformTermsDocument({ version: request.query.get('version') });
    return mapResultToHttp(result);
  },
});
