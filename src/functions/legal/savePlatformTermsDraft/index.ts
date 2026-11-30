import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeSavePlatformTermsDraft } from '../../../application/legal/savePlatformTermsDraft/executeSavePlatformTermsDraft';
import { mapResultToHttp } from '../../_shared/mapResultToHttp';
import { internalServerError } from '../../_shared/internalServerError';

app.http('savePlatformTermsDraft', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'platform/terms/draft',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const body = await request.json();
      const result = await executeSavePlatformTermsDraft({ body }, request);
      return mapResultToHttp(result);
    } catch (error) {
      return internalServerError('savePlatformTermsDraft', error);
    }
  },
});
