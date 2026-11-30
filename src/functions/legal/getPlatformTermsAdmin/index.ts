import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeGetPlatformTermsAdmin } from '../../../application/legal/getPlatformTermsAdmin/executeGetPlatformTermsAdmin';
import { mapResultToHttp } from '../../_shared/mapResultToHttp';

app.http('getPlatformTermsAdmin', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'platform/terms',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const result = await executeGetPlatformTermsAdmin(request);
    return mapResultToHttp(result);
  },
});
