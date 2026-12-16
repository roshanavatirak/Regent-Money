import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeNotifications } from './notificationMerge.ts';

const goal = { id: 'notif_1', userId: 'u1', agentId: 'regent_signal', payload: { deepLink: 'goals' } };
const local = { id: 'notif_breach_1', userId: 'local' };
const bill = { id: 'notif_2', userId: 'u1', agentId: 'regent_signal', payload: { deepLink: 'home' } };

test('a goal message goes once the server stops sending it', () => {
  assert.deepEqual(mergeNotifications([], [goal, local, bill]).map((n) => n.id), ['notif_breach_1', 'notif_2']);
});

test('a goal message the server still sends stays, once', () => {
  assert.deepEqual(mergeNotifications([goal], [goal, local]).map((n) => n.id), ['notif_1', 'notif_breach_1']);
});
