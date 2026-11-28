import { app } from '@azure/functions';
import { runAuditLogRetention } from '../../../application/audit/retention/runAuditLogRetention';

// Daily sweep of activity-log entries past the platform's auditLogRetentionDays (SPECS §11).
// Unlimited (-1) deletes nothing.
app.timer('auditLogRetention', {
  schedule: '0 15 4 * * *', // daily, 04:15 UTC
  handler: async () => {
    await runAuditLogRetention({ now: new Date() });
  },
});
