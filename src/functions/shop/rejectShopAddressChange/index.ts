import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeRejectShopAddressChange } from '../../../application/shop/rejectShopAddressChange/executeRejectShopAddressChange';
import { mapResultToHttp } from '../../_shared/mapResultToHttp';
import { internalServerError } from '../../_shared/internalServerError';

app.http('rejectShopAddressChange', {
  methods: ['DELETE'],
  authLevel: 'anonymous',
  route: 'shops/{shopId}/address-change-request',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const shopId = request.params.shopId;
      // Optional JSON body { reason }; an empty or non-JSON body means no reason.
      const body = (await request.json().catch(() => ({}))) as { reason?: string } | null;

      const result = await executeRejectShopAddressChange({ shopId, reason: body?.reason }, request);

      return mapResultToHttp(result);
    } catch (error) {
      return internalServerError('rejectShopAddressChange', error);
    }
  },
});
