import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeCancelOrder } from '../../../application/order/refunds/executeCancelOrder';
import { BODY_NOT_OBJECT_ERROR } from '../../../domain/order/orderErrors';
import { mapResultToHttp } from '../../_shared/mapResultToHttp';
import { readJsonObject } from '../../_shared/readJsonObject';
import { internalServerError } from '../../_shared/internalServerError';

app.http('cancelOrder', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'shops/{shopId}/orders/{orderId}/cancel',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const body = await readJsonObject(request);
      if (!body) return { status: 400, jsonBody: { error: BODY_NOT_OBJECT_ERROR } };
      const { shopId, orderId } = request.params;
      return mapResultToHttp(await executeCancelOrder({ ...body, shopId, orderId }, request));
    } catch (error) {
      return internalServerError('cancelOrder', error);
    }
  },
});
