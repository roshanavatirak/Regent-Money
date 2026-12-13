import { DataHealthService, isTransferRise, istDayOf } from './data-health.service';

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 1, 6, 0);

describe('isTransferRise', () => {
  it('needs at least 20, and 3x the usual day', () => {
    expect(isTransferRise(19, [])).toBe(false);
    expect(isTransferRise(20, [])).toBe(true);
    expect(isTransferRise(25, [10, 12])).toBe(false);
    expect(isTransferRise(40, [10, 12])).toBe(true);
  });
});

describe('DataHealthService transfers', () => {
  it('counts linker outcomes per Indian day, newest first', async () => {
    const h = new DataHealthService();
    h.countTransfer('linked', T0);
    h.countTransfer('mirrored', T0);
    h.countTransfer('adopted', T0 + DAY);
    const { days, unlinkedLast30Days } = await h.transferHealth(T0 + DAY);
    expect(days.map((d) => d.day)).toEqual([istDayOf(T0 + DAY), istDayOf(T0)]);
    expect(days[1]).toMatchObject({ linked: 1, mirrored: 1, adopted: 0 });
    expect(unlinkedLast30Days).toBeNull();
  });

  it('keeps two weeks', async () => {
    const h = new DataHealthService();
    for (let i = 0; i < 20; i++) h.countTransfer('linked', T0 + i * DAY);
    expect((await h.transferHealth()).days).toHaveLength(14);
  });

  it('raises one transfer_rise alert on a day with far more unlinked transfers', () => {
    const h = new DataHealthService();
    for (let d = 0; d < 7; d++) for (let i = 0; i < 2; i++) h.countTransfer('unpaired', T0 + d * DAY);
    for (let i = 0; i < 30; i++) h.countTransfer('unpaired', T0 + 7 * DAY);
    const rise = h.summary().find((p) => p.kind === 'transfer_rise');
    expect(rise?.count).toBe(1);
  });

  it('reads the unlinked count at most every 10 minutes', async () => {
    const h = new DataHealthService();
    const probe = jest.fn(async () => 7);
    h.setUnlinkedTransferProbe(probe);
    expect((await h.transferHealth(T0)).unlinkedLast30Days).toBe(7);
    await h.transferHealth(T0 + 60_000);
    expect(probe).toHaveBeenCalledTimes(1);
    await h.transferHealth(T0 + 11 * 60_000);
    expect(probe).toHaveBeenCalledTimes(2);
  });
});
