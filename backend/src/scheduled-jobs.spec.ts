import { scheduledJobsEnabled } from './scheduled-jobs';

describe('scheduledJobsEnabled', () => {
  it('is on when the setting is missing or empty (old behaviour)', () => {
    expect(scheduledJobsEnabled(undefined)).toBe(true);
    expect(scheduledJobsEnabled('')).toBe(true);
    expect(scheduledJobsEnabled('on')).toBe(true);
    expect(scheduledJobsEnabled('true')).toBe(true);
  });

  it('is off for the usual "off" spellings, any case and spacing', () => {
    for (const v of ['off', 'OFF', ' Off ', 'false', '0', 'no', 'disabled']) {
      expect(scheduledJobsEnabled(v)).toBe(false);
    }
  });
});
