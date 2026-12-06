const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { summarizeGrievances, safeReportRow } = require('../src/services/reporting');
const management = require('../src/routes/management');

test('Step 24 analytics aggregate all rows and preserve report privacy', async () => {
  const result = summarizeGrievances([
    { number: 'G-1', package: 'p1', assignedOfficer: 'u1', category: 'Payment delay', status: 'Resolved', amount: 100, submittedAt: '2026-01-02T00:00:00Z', resolvedAt: '2026-01-05T00:00:00Z', breached: false },
    { number: 'G-2', package: 'p1', assignedOfficer: 'u1', category: 'Other', status: 'Open', amount: 50, submittedAt: '2026-02-02T00:00:00Z', breached: true },
    { number: 'G-3', package: 'p2', assignedOfficer: 'u2', category: 'Other', status: 'Closed', amount: 25, submittedAt: '2026-02-02T00:00:00Z', resolvedAt: '2026-02-10T00:00:00Z', breached: false }
  ], { packageNames: new Map([['p1', 'P-01 — Package One'], ['p2', 'P-02 — Package Two']]), officerNames: new Map([['u1', 'Officer One'], ['u2', 'Officer Two']]) });
  assert.equal(result.totalDisputedAmount, 175);
  assert.equal(result.resolutionSuccessRate.percentage, 2 / 3 * 100);
  assert.equal(result.packageCounts.reduce((sum, row) => sum + row.count, 0), 3);
  assert.deepEqual(result.officerPerformance.map(row => row.assigned).sort(), [1, 2]);
  const safe = safeReportRow({ number: 'G-1', company: { name: 'Company' }, package: { code: 'P-01', name: 'Package' }, category: 'Other', otherCategory: 'Access', subject: 'Subject', amount: 100, status: 'Resolved', level: 1, assignedOfficer: { name: 'Officer' }, internalNotes: [{ text: 'secret' }], events: [{ internal: true }] });
  assert.equal('internalNotes' in safe, false);
  assert.equal('events' in safe, false);
});

test('Step 24 report endpoints require the existing admin authentication guard', async () => {
  const app = express();
  app.use('/api', management({}));
  const server = await new Promise(resolve => { const value = app.listen(0, '127.0.0.1', () => resolve(value)); });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/reports/register.xlsx`);
    assert.equal(response.status, 401);
  } finally {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  }
});
