import { app } from '@azure/functions';
import { executeLegalTakedown } from '../../../application/legal/legalTakedown/executeLegalTakedown';

app.timer('legalTakedown', {
  schedule: '0 0 3 * * *', // daily, 03:00 UTC
  handler: async () => {
    await executeLegalTakedown({ now: new Date() });
  },
});
