const test = require('node:test');
const assert = require('node:assert/strict');
const { priority } = require('../src/services/priority');
const { sendDeadlineReminders } = require('../src/services/reminders');

test('Step 22 priority thresholds are deterministic and display-only', () => {
  assert.equal(priority({ slaOverdue: true }), 'CRITICAL');
  assert.equal(priority({ amount: 2500000 }), 'CRITICAL');
  assert.equal(priority({ slaRemainingWorkingDays: 2 }), 'HIGH');
  assert.equal(priority({ category: 'Land or site hindrance' }), 'HIGH');
  assert.equal(priority({ amount: 250000 }), 'MEDIUM');
  assert.equal(priority({ amount: 1, category: 'Other', slaRemainingWorkingDays: 6 }), 'LOW');
});

test('Step 22 reminders use persistent atomic keys and do not duplicate', async () => {
  const now = new Date('2026-12-07T00:00:00.000Z');
  const grievance = { _id: '507f1f77bcf86cd799439011', number: 'TCP-1', assignedOfficer: '507f1f77bcf86cd799439012', currentDeadline: new Date('2026-12-08T00:00:00.000Z') };
  const keys = new Set();
  const models = {
    Holiday: { find: () => ({ select: () => ({ lean: async () => [] }) }) },
    Grievance: { find: () => ({ select: () => ({ cursor: () => ({ async *[Symbol.asyncIterator]() { yield grievance; } }) }) }) },
    NotificationOutbox: { updateOne: async (_filter, update) => { const key = update.$setOnInsert.eventKey; if (keys.has(key)) return { upsertedCount: 0 }; keys.add(key); return { upsertedCount: 1 }; } }
  };
  assert.equal(await sendDeadlineReminders(models, now), 1);
  assert.equal(await sendDeadlineReminders(models, now), 0);
});
