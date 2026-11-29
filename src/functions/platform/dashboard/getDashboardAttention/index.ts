import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeGetDashboardAttention } from '../../../../application/report/getDashboardAttention/executeGetDashboardAttention';
import { mapResultToHttp } from '../../../_shared/mapResultToHttp';
import { internalServerError } from '../../../_shared/internalServerError';

app.http('getDashboardAttention', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'platform/dashboard/attention',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const result = await executeGetDashboardAttention(request);
      return mapResultToHttp(result);
    } catch (error) {
      return internalServerError('getDashboardAttention', error);
    }
  },
});
