import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeDeleteDiscountCode } from '../../../application/promotion/deleteDiscountCode/executeDeleteDiscountCode';
import { mapResultToHttp } from '../../_shared/mapResultToHttp';
import { internalServerError } from '../../_shared/internalServerError';

app.http('deleteDiscountCode', {
  methods: ['DELETE'],
  authLevel: 'anonymous',
  route: 'shops/{shopId}/discount-codes/{codeId}',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    try {
      return mapResultToHttp(await executeDeleteDiscountCode({ shopId: request.params.shopId, codeId: request.params.codeId }, request));
    } catch (error) {
      return internalServerError('deleteDiscountCode', error);
    }
  },
});
