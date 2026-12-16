import assert from 'node:assert';
import { test } from 'node:test';
import { updateBeforeTerms, type UpdateSteps } from './updateBeforeTerms.ts';

function steps(over: Partial<UpdateSteps> = {}) {
  const log: string[] = [];
  let tried: string | null = null;
  const s: UpdateSteps = {
    check: async () => 'u2',
    download: async () => { log.push('download'); return true; },
    restart: async () => { log.push('restart'); },
    lastTried: () => tried,
    markTried: (id) => { tried = id; },
    stillNeeded: () => true,
    ...over,
  };
  return { s, log };
}

test('a waiting update is installed before the Terms screen', async () => {
  const { s, log } = steps();
  assert.equal(await updateBeforeTerms(s, () => log.push('found')), 'restarting');
  assert.deepEqual(log, ['found', 'download', 'restart']);
});

test('no update, offline, or a failed download: the Terms screen just shows', async () => {
  const fail = async () => { throw new Error('offline'); };
  for (const over of [{ check: async () => null }, { check: fail }, { download: fail }, { download: async () => false }]) {
    const { s, log } = steps(over);
    assert.equal(await updateBeforeTerms(s), 'none');
    assert.ok(!log.includes('restart'));
  }
});

test('never restarts twice for the same update', async () => {
  const { s, log } = steps();
  await updateBeforeTerms(s);
  assert.equal(await updateBeforeTerms(s), 'none');
  assert.equal(log.filter((l) => l === 'restart').length, 1);
});

test('does not restart someone who agreed while it was downloading', async () => {
  let needed = true;
  const { s, log } = steps({ stillNeeded: () => needed, download: async () => { needed = false; return true; } });
  assert.equal(await updateBeforeTerms(s), 'none');
  assert.ok(!log.includes('restart'));
});
