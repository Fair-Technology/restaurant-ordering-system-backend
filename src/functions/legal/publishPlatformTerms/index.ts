import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executePublishPlatformTerms } from '../../../application/legal/publishPlatformTerms/executePublishPlatformTerms';
import { mapResultToHttp } from '../../_shared/mapResultToHttp';
import { internalServerError } from '../../_shared/internalServerError';

app.http('publishPlatformTerms', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'platform/terms/publish',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const result = await executePublishPlatformTerms({}, request);
      return mapResultToHttp(result);
    } catch (error) {
      return internalServerError('publishPlatformTerms', error);
    }
  },
});
