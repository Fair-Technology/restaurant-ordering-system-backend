import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeRemoveShopSubscriptionOverride } from '../../../application/subscription/overrideShopSubscription/executeRemoveShopSubscriptionOverride';
import { internalServerError } from '../../_shared/internalServerError';
import { mapResultToHttp } from '../../_shared/mapResultToHttp';

app.http('removeShopSubscriptionOverride', {
  methods: ['DELETE'],
  authLevel: 'anonymous',
  route: 'shops/{shopId}/subscription/override',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const shopId = request.params.shopId;
      const result = await executeRemoveShopSubscriptionOverride(shopId, request);
      return mapResultToHttp(result);
    } catch (error) {
      return internalServerError('removeShopSubscriptionOverride', error);
    }
  },
});
