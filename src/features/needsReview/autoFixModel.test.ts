import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planRecheck,
  answersFromRules,
  isTouched,
  liveFixes,
  unseenCount,
  fixWhy,
  UNDO_WINDOW_MS,
  type AutoFix,
  type TemplateAnswer,
} from './autoFixModel.ts';
import type { Doubt } from './recheckModel.ts';

const doubt = (rowId: string, ledger: Doubt['ledger'], reason: Doubt['reason'], templateKey = 'tpl_00000000'): Doubt => ({
  rowId,
  ledger,
  reason,
  templateKey,
});

test('a message that is not a payment at all is removed on its own', () => {
  const plan = planRecheck([doubt('income_sms_1', 'income', 'ignored')], new Map([['income_sms_1', { id: 'income_sms_1' }]]), new Map());
  assert.deepEqual(plan.remove.map((r) => [r.doubt.rowId, r.reason]), [['income_sms_1', 'ignored']]);
  assert.equal(plan.ask.length, 0);
});

test('a row the user linked or annotated is asked about, not removed', () => {
  const rows = new Map<string, any>([
    ['tx_sms_1', { id: 'tx_sms_1', counterpartyId: 'cp_1' }],
    ['tx_sms_2', { id: 'tx_sms_2', note: 'rent' }],
    ['tx_sms_3', { id: 'tx_sms_3', note: '   ' }],
  ]);
  const plan = planRecheck(
    [doubt('tx_sms_1', 'transaction', 'ignored'), doubt('tx_sms_2', 'transaction', 'ignored'), doubt('tx_sms_3', 'transaction', 'ignored')],
    rows,
    new Map(),
  );
  assert.deepEqual(plan.ask.map((d) => d.rowId), ['tx_sms_1', 'tx_sms_2']);
  assert.deepEqual(plan.remove.map((r) => r.doubt.rowId), ['tx_sms_3']);
});

test('a row we have no copy of is never removed', () => {
  assert.equal(isTouched(undefined), true);
  const plan = planRecheck([doubt('income_sms_9', 'income', 'ignored')], new Map(), new Map());
  assert.equal(plan.remove.length, 0);
});

test('a saved answer settles the doubt for its own ledger only', () => {
  const rules = new Map<string, TemplateAnswer>([
    ['tpl_no_in', 'not_money_in'],
    ['tpl_yes_in', 'money_in'],
    ['tpl_no_out', 'not_money_out'],
  ]);
  const rows = new Map<string, any>([
    ['a', { id: 'a', counterpartyId: 'cp' }],
    ['b', { id: 'b' }],
    ['c', { id: 'c' }],
    ['d', { id: 'd' }],
  ]);
  const plan = planRecheck(
    [
      // "not money in" wins even over a row the user touched: they told us so
      doubt('a', 'income', 'low_confidence', 'tpl_no_in'),
      // "money in": nothing to do, not even asking
      doubt('b', 'income', 'low_confidence', 'tpl_yes_in'),
      doubt('c', 'transaction', 'not_debit', 'tpl_no_out'),
      // a credit answer doesn't settle a spend
      doubt('d', 'transaction', 'not_debit', 'tpl_no_in'),
    ],
    rows,
    rules,
  );
  assert.deepEqual(plan.remove.map((r) => [r.doubt.rowId, r.reason]), [['a', 'rule'], ['c', 'rule']]);
  assert.deepEqual(plan.ask.map((d) => d.rowId), ['d']);
});

test('doubts that are not clear-cut are still asked about', () => {
  const rows = new Map<string, any>([['x', { id: 'x' }], ['y', { id: 'y' }]]);
  const plan = planRecheck([doubt('x', 'income', 'low_confidence'), doubt('y', 'income', 'not_credit')], rows, new Map());
  assert.equal(plan.remove.length, 0);
  assert.deepEqual(plan.ask.map((d) => d.rowId), ['x', 'y']);
});

test('rows already waiting get the saved answer for their template', () => {
  const rules = new Map<string, TemplateAnswer>([
    ['tpl_a', 'not_money_in'],
    ['tpl_b', 'money_out'],
    ['tpl_c', 'money_in'],
  ]);
  const out = answersFromRules(
    [
      { id: '1', type: 'credit', templateKey: 'tpl_a' },
      { id: '2', type: 'debit', templateKey: 'tpl_b' },
      { id: '3', type: 'debit', templateKey: 'tpl_c' },
      { id: '4', type: 'credit', templateKey: null },
      { id: '5', type: 'credit', templateKey: 'tpl_c' },
    ],
    rules,
  );
  assert.deepEqual(out, [
    { rowId: '1', answer: 'not_money_in' },
    { rowId: '2', answer: 'money_in' },
    { rowId: '5', answer: 'money_in' },
  ]);
});

test('undo is offered for 14 days; the banner counts the unseen ones', () => {
  const now = 1_800_000_000_000;
  const fix = (rowId: string, ageMs: number, seen: boolean): AutoFix => ({
    rowId,
    ledger: 'income',
    reason: 'ignored',
    fixedAt: now - ageMs,
    seen,
    row: {},
  });
  const list = [fix('old', UNDO_WINDOW_MS + 1, false), fix('new', 1000, false), fix('seen', 500, true)];
  assert.deepEqual(liveFixes(list, now).map((f) => f.rowId), ['seen', 'new']);
  assert.equal(unseenCount(list, now), 1);
});

test('the reason line says why it was removed', () => {
  assert.equal(fixWhy({ reason: 'ignored', ledger: 'income' }), "The message isn't a payment");
  assert.equal(fixWhy({ reason: 'rule', ledger: 'transaction' }), 'You said messages like this are not money out');
});
