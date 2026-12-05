import { extractQueryRows } from './query-rows';

describe('extractQueryRows', () => {
  it('reads the rows of an UPDATE ... RETURNING ([rows, rowCount])', () => {
    expect(extractQueryRows([[{ id: 1 }], 1])).toEqual([{ id: 1 }]);
  });

  it('gives no rows when the UPDATE matched nothing', () => {
    expect(extractQueryRows([[], 0])).toEqual([]);
  });

  it('passes SELECT rows through', () => {
    expect(extractQueryRows([{ id: 1 }, { id: 2 }])).toEqual([
      { id: 1 },
      { id: 2 },
    ]);
  });

  it('handles empty answers', () => {
    expect(extractQueryRows(undefined)).toEqual([]);
    expect(extractQueryRows([])).toEqual([]);
  });
});
