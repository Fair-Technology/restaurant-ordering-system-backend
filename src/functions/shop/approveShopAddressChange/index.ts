import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeApproveShopAddressChange } from '../../../application/shop/approveShopAddressChange/executeApproveShopAddressChange';
import { mapResultToHttp } from '../../_shared/mapResultToHttp';
import { internalServerError } from '../../_shared/internalServerError';

app.http('approveShopAddressChange', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'shops/{shopId}/address-change-request/approve',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const shopId = request.params.shopId;

      const result = await executeApproveShopAddressChange({ shopId }, request);

      return mapResultToHttp(result);
    } catch (error) {
      return internalServerError('approveShopAddressChange', error);
    }
  },
});
