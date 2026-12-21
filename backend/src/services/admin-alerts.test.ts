import test from 'node:test';
import assert from 'node:assert/strict';
import { adminAlertChats, adminAlertEmails, adminAlertMessage } from './admin-alerts';

test('admin alert recipients', () => {
  process.env.ADMIN_EMAILS = 'a@x.io:owner,b@x.io:viewer,c@x.io:operator';
  process.env.ADMIN_ALERT_EMAILS = ' team@hermesagg.xyz , "A@x.io", bad';
  process.env.ADMIN_TELEGRAM_CHAT_IDS = '123, -456,x';
  assert.deepEqual(adminAlertEmails(), ['a@x.io', 'c@x.io', 'team@hermesagg.xyz']);
  assert.deepEqual(adminAlertChats(), [123, -456]);
});

test('a hold reads as deposits paused', () => {
  const m = adminAlertMessage({ id: 1, routeId: 'nysa-rwa-prime', kind: 'value-fall', title: 't', detail: 'd', reason: 'r', measured: -0.0009, normal: null, threshold: -0.0005, hold: true, firstAt: Date.UTC(2026, 11, 21, 0, 29), lastAt: 0, clearedAt: null, clearedBy: null });
  assert.equal(m.subject, 'Deposits paused: Nysa RWA Prime');
  assert.match(m.lines[3], /2026-12-21 00:29 UTC/);
});
