import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeGetPlatformSupportEmail } from '../../../../application/platform/getPlatformSupportEmail/executeGetPlatformSupportEmail';
import { mapResultToHttp } from '../../../_shared/mapResultToHttp';

app.http('getPlatformSupportEmail', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'platform/support-email',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    const result = await executeGetPlatformSupportEmail(request);
    return mapResultToHttp(result);
  },
});
