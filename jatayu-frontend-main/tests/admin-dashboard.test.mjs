import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const dashboardLib = fs.readFileSync(
  path.resolve('lib/adminDashboard.ts'),
  'utf8',
);

test('adminDashboard.ts removes hardcoded mock metric arrays', () => {
  assert.equal(dashboardLib.includes('PRIMARY_METRICS'), false);
  assert.equal(dashboardLib.includes('SECONDARY_METRICS'), false);
  assert.equal(dashboardLib.includes('GMV_TREND_14D'), false);
  assert.equal(dashboardLib.includes('RECENT_ACTIVITY'), false);
  assert.equal(dashboardLib.includes('Priya Sharma'), false);
});

test('adminDashboard.ts exports formatCompactInrFromPaise, formatCompactCount, and formatRelativeTime', () => {
  assert.match(dashboardLib, /export function formatCompactInrFromPaise/);
  assert.match(dashboardLib, /export function formatCompactCount/);
  assert.match(dashboardLib, /export function formatRelativeTime/);
});

