const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const mongoose = require('mongoose');
const express = require('express');
const { createModels } = require('../src/models');
const { digest } = require('../src/security');
const { dashboard } = require('../src/services/dashboard');
const { addDays } = require('../src/services/sla');

test('Step 5 dashboard metrics and authenticated scope against isolated Mongo collections', async t => {
  require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });
  const connection = await mongoose.createConnection(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 }).asPromise();
  const prefix = 'tcp_step5_test_' + randomBytes(8).toString('hex') + '_';
  const m = createModels(connection, prefix);
  let server;
  t.after(async () => {
    if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    try {
      for (const model of Object.values(m)) {
        assert.ok(model.collection.name.startsWith(prefix));
        await model.collection.drop().catch(e => { if (e.code !== 26) throw e; });
      }
    } finally { await connection.close(); }
  });
  await Promise.all(Object.values(m).map(model => model.init()));
  const company = new mongoose.Types.ObjectId(), otherCompany = new mongoose.Types.ObjectId();
  const users = {}, tokens = {};
  for (const role of ['admin', 'contractor', 'level1', 'level2', 'level3', 'other']) {
    users[role] = await m.User.create({ name: role, email: role + '@dashboard.test', passwordHash: 'unused', role: role === 'other' ? 'contractor' : role, company: role === 'other' ? otherCompany : company });
    tokens[role] = randomBytes(32).toString('hex');
    await m.Session.create({ user: users[role]._id, tokenHash: digest(tokens[role]), expiresAt: new Date(Date.now() + 60000) });
  }
  const snapshot = Object.fromEntries([1, 2, 3].map(n => ['level' + n, users['level' + n]._id]));
  const start = new Date('2026-01-09T00:00:00+05:30');
  const now = new Date('2026-03-20T00:00:00+05:30');
  await m.Holiday.create({ date: '2026-01-12', name: 'Fixture holiday' });
  async function fixture(extra = {}) {
    return m.Grievance.create({ number: randomBytes(12).toString('hex'), contractor: users.contractor._id,
      company, package: new mongoose.Types.ObjectId(), category: 'Other', subject: 'Private subject', description: 'Private description',
      submittedAt: now, assignedOfficer: users.level1._id, routingSnapshot: snapshot, ...extra });
  }
  await t.test('empty metrics have zero counts and null average', async () => {
    const result = await dashboard(m, users.admin, now);
    assert.equal(result.totals.total, 0);
    assert.equal(result.averageResolutionWorkingDays, null);
    assert.deepEqual(result.breachRateByOfficer, []);
    assert.deepEqual(result.slaMonitoring, { upcoming: 0, overdue: 0, paused: 0 });
  });
  // Midnight boundaries make hand-counted working-day bucket edges exact.
  for (const days of [0, 7, 8, 15, 16, 30, 31]) {
    const submittedAt = addDays(start, 40 - days, ['2026-01-12']);
    await fixture({ submittedAt });
  }
  const boundaryNow = addDays(start, 40, ['2026-01-12']);
  await t.test('working-day ageing includes every boundary', async () => {
    assert.deepEqual((await dashboard(m, users.admin, boundaryNow)).ageing, { '0-7': 2, '8-15': 2, '16-30': 2, '>30': 1 });
  });
  const missed = { action: 'escalated', previousOfficer: users.level1._id, nextOfficer: users.level2._id };
  await fixture({ status: 'Awaiting Contractor', level: 2, assignedOfficer: users.level2._id, slaHistory: [missed, missed] });
  await fixture({ status: 'Reopened', level: 3, assignedOfficer: users.level3._id, breached: true,
    slaHistory: [{ action: 'breached', previousOfficer: users.level3._id, nextOfficer: users.level3._id }] });
  for (const status of ['Resolved', 'Closed']) await fixture({ status, submittedAt: start, resolvedAt: new Date('2026-01-14T00:00:00+05:30') });
  await fixture({ status: 'Closed' }); // Legacy closure without resolution timestamp.
  await fixture({ company: otherCompany, category: 'Payment delay' });
  await t.test('totals, grouping, attribution, deduplication and Mongo holiday resolution average', async () => {
    const result = await dashboard(m, users.admin, now);
    assert.deepEqual(result.totals, { total: 13, open: 10, resolved: 1, closed: 2, reopened: 1, escalated: 2, breached: 1 });
    assert.deepEqual(result.slaMonitoring, { upcoming: 0, overdue: 1, paused: 0 });
    assert.equal(result.openByCategory.Other, 9);
    assert.equal(result.openByCategory['Payment delay'], 1);
    assert.deepEqual(result.openByLevel, { 1: 8, 2: 1, 3: 1 });
    assert.equal(result.resolutionCount, 2);
    assert.equal(result.averageResolutionWorkingDays, 2); // Friday + Tuesday; second Saturday, Sunday, holiday excluded.
    const row = role => result.breachRateByOfficer.find(r => r.officer === String(users[role]._id));
    assert.deepEqual(row('level1'), { officer: String(users.level1._id), handled: 13, breached: 1, breachRate: 1 / 13 });
    assert.deepEqual(row('level2'), { officer: String(users.level2._id), handled: 2, breached: 0, breachRate: 0 });
    assert.equal(row('level3').breachRate, 1);
  });
  const app = express();
  app.use('/api', require('../src/routes/dashboard')(m));
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const request = (token, query = '') => fetch('http://127.0.0.1:' + server.address().port + '/api/dashboard' + query,
    { headers: token ? { Authorization: 'Bearer ' + token } : {} });
  await t.test('all roles use grievanceFilter; caller query cannot override scope; response is aggregate only', async () => {
    assert.equal((await request()).status, 401);
    assert.equal((await request('bad')).status, 401);
    for (const [role, total] of Object.entries({ admin: 13, contractor: 12, other: 1, level1: 11, level2: 1, level3: 1 })) {
      const response = await request(tokens[role], '?company=' + otherCompany + '&assignedOfficer=' + users.level1._id);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const body = await response.json();
      assert.equal(body.totals.total, total);
      assert.equal(JSON.stringify(body).includes('Private'), false);
      if (role === 'other') assert.equal(body.breachRateByOfficer.length, 1);
    }
    await m.User.updateOne({ _id: users.other._id }, { active: false });
    assert.equal((await request(tokens.other)).status, 401);
    await m.Session.updateOne({ user: users.contractor._id }, { expiresAt: new Date(0) });
    assert.equal((await request(tokens.contractor)).status, 401);
  });
});
