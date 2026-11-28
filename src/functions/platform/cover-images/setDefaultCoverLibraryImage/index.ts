import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeSetDefaultCoverLibraryImage } from '../../../../application/coverImageLibrary/setDefaultCoverLibraryImage/executeSetDefaultCoverLibraryImage';
import { mapResultToHttp } from '../../../_shared/mapResultToHttp';
import { internalServerError } from '../../../_shared/internalServerError';

app.http('setDefaultCoverLibraryImage', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'platform/cover-images/{imageId}/default',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const imageId = request.params.imageId;
      if (!imageId) {
        return { status: 400, jsonBody: { error: 'imageId path parameter is required' } };
      }
      const result = await executeSetDefaultCoverLibraryImage({ imageId }, request);
      return mapResultToHttp(result);
    } catch (error) {
      return internalServerError('setDefaultCoverLibraryImage', error);
    }
  },
});
