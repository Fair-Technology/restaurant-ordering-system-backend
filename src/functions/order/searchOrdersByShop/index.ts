import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeSearchOrdersByShop } from '../../../application/order/searchOrdersByShop/executeSearchOrdersByShop';
import { mapResultToHttp } from '../../_shared/mapResultToHttp';
import { internalServerError } from '../../_shared/internalServerError';

app.http('searchOrdersByShop', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'shops/{shopId}/orders/search',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const shopId = request.params.shopId;
      const q = request.query.get('q');
      const pageParam = request.query.get('page');
      const pageSizeParam = request.query.get('pageSize');
      const result = await executeSearchOrdersByShop(
        {
          shopId,
          q: q ?? '',
          page: pageParam ? Number(pageParam) : undefined,
          pageSize: pageSizeParam ? Number(pageSizeParam) : undefined,
        },
        request,
      );
      return mapResultToHttp(result);
    } catch (error) {
      return internalServerError('searchOrdersByShop', error);
    }
  },
});
