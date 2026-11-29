import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeRequestShopAddressChange } from '../../../application/shop/requestShopAddressChange/executeRequestShopAddressChange';
import { mapResultToHttp } from '../../_shared/mapResultToHttp';
import { internalServerError } from '../../_shared/internalServerError';

app.http('requestShopAddressChange', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'shops/{shopId}/address-change-request',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const shopId = request.params.shopId;
      const body = (await request.json()) as {
        street?: string;
        city?: string;
        state?: string;
        postcode?: string;
        country?: string;
      };

      const result = await executeRequestShopAddressChange(
        {
          shopId,
          street: body.street ?? '',
          city: body.city ?? '',
          state: body.state,
          postcode: body.postcode ?? '',
          country: body.country ?? '',
        },
        request,
      );

      return mapResultToHttp(result);
    } catch (error) {
      return internalServerError('requestShopAddressChange', error);
    }
  },
});
