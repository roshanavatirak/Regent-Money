import { Logger } from '@nestjs/common';

/**
 * Scheduled jobs (daily notifications, email broadcasts, purges, keep-alive) must run on exactly
 * one server. When more than one server shares the same database (e.g. Render + Oracle), set
 * SCHEDULED_JOBS=off on every server except the one that should run them.
 *
 * Default is on, so a server with no setting behaves exactly as before.
 */
export function scheduledJobsEnabled(value: string | undefined = process.env.SCHEDULED_JOBS): boolean {
  const v = (value ?? '').trim().toLowerCase();
  return !['off', 'false', '0', 'no', 'disabled'].includes(v);
}

export function logScheduledJobsMode(enabled: boolean): void {
  new Logger('ScheduledJobs').log(
    enabled
      ? 'Scheduled jobs are ON on this server.'
      : 'Scheduled jobs are OFF on this server (SCHEDULED_JOBS=off). Another server must run them.',
  );
}
