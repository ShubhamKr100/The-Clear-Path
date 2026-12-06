const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomBytes } = require('node:crypto');
const { createModels } = require('../src/models');
const { hashPassword } = require('../src/security');
const { createApp } = require('../src/app');
const { working, deadline, pausedDuration, extend, DAY, validDate, initialSla } = require('../src/services/sla');
const { checkEscalations } = require('../src/services/escalation');
const at = (date, time = '17:00:00') => new Date(`${date}T${time}+05:30`);

test('IST working calendar, holidays, Saturdays, month/year and cutoff boundaries', () => {
  for (const day of ['2026-01-04', '2026-01-10', '2026-01-24']) assert.equal(working(at(day)), false);
  for (const day of ['2026-01-03', '2026-01-17', '2026-01-31']) assert.equal(working(at(day)), true);
  assert.equal(working(at('2026-01-05'), ['2026-01-05']), false);
  assert.equal(+deadline(at('2026-01-09'), 2, ['2026-01-12']), +at('2026-01-14', '18:00:00'));
  assert.equal(+deadline(at('2026-01-09', '18:00:00'), 2, ['2026-01-12']), +at('2026-01-14', '18:00:00'));
  assert.equal(+deadline(at('2026-01-09', '18:00:01'), 2, ['2026-01-12']), +at('2026-01-15', '18:00:00'));
  assert.equal(+deadline(at('2026-12-31'), 2, ['2027-01-01']), +at('2027-01-04', '18:00:00'));
  assert.equal(validDate('2026-02-30'), false);
  assert.equal(validDate('2028-02-29'), true);
});
test('pause excludes nonworking dates and retains repeated fractional pauses', () => {
  const holidays = ['2026-01-12'];
  const duration = pausedDuration(at('2026-01-09'), at('2026-01-14'), holidays);
  assert.equal(duration, 2 * DAY);
  assert.equal(+extend(at('2026-01-15', '18:00:00'), duration, holidays), +at('2026-01-17', '18:00:00'));
  const small = pausedDuration(at('2026-01-13', '10:00:00'), at('2026-01-13', '12:00:00'));
  assert.equal(+extend(extend(at('2026-01-15', '18:00:00'), small), small), +at('2026-01-15', '22:00:00'));
});

test('SLA integration: persisted escalation, concurrent workers, restart and holiday permissions', async t => {
  require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });
  const uri = process.env.MONGODB_URI;
  const connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 5000 }).asPromise();
  const prefix = 'tcp_step3_test_' + randomBytes(8).toString('hex') + '_';
  const m = createModels(connection, prefix);
  let server, otherConnection;
  t.after(async () => {
    if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    if (otherConnection) await otherConnection.close();
    try { for (const model of Object.values(m)) {
      assert.ok(model.collection.name.startsWith(prefix));
      await model.collection.drop().catch(e => { if (e.code !== 26) throw e; });
    } } finally { await connection.close(); }
  });
  await Promise.all(Object.values(m).map(model => model.init()));
  assert.equal((await connection.db.command({ ping: 1 })).ok, 1);
  const company = await m.Company.create({ name: 'Test SLA' });
  const p = await m.Package.create({ code: 'SLA', name: 'SLA', companies: [company._id] });
  const users = {}, tokens = {};
  const passwordHash = await hashPassword('Test-only-password!');
  for (const role of ['admin', 'contractor', 'level1', 'level2', 'level3']) users[role] = await m.User.create({ name: role, email: role + '@sla.test', role, passwordHash, company: role === 'contractor' ? company._id : undefined });
  const routingSnapshot = { level1: users.level1._id, level2: users.level2._id, level3: users.level3._id };
  await m.RoutingRule.create({ package: p._id, category: 'Other', ...routingSnapshot });
  server = await new Promise(resolve => { const s = createApp(m).listen(0, '127.0.0.1', () => resolve(s)); });
  async function req(method, path, role, body) {
    const r = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(tokens[role] ? { Authorization: 'Bearer ' + tokens[role] } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: r.status === 204 ? null : await r.json() };
  }
  for (const role of Object.keys(users)) {
    const r = await req('POST', '/auth/login', role, { email: users[role].email, password: 'Test-only-password!' });
    assert.equal(r.status, 200); tokens[role] = r.body.token;
  }
  await t.test('holiday CRUD, exact date validation and admin-only access', async () => {
    assert.equal((await req('GET', '/admin/holidays')).status, 401);
    for (const role of ['contractor', 'level1', 'level2', 'level3']) assert.equal((await req('POST', '/admin/holidays', role, { date: '2026-01-12', name: 'Holiday' })).status, 403);
    assert.equal((await req('POST', '/admin/holidays', 'admin', { date: '2026-02-30', name: 'Invalid' })).status, 400);
    const h = await req('POST', '/admin/holidays', 'admin', { date: '2026-01-12', name: 'Holiday' });
    assert.equal(h.status, 201);
    assert.equal((await req('POST', '/admin/holidays', 'admin', { date: '2026-01-12', name: 'Duplicate' })).status, 409);
    assert.equal((await req('PUT', '/admin/holidays/' + h.body.holiday._id, 'admin', { date: '2026-01-12', name: 'Updated' })).status, 200);
    assert.equal((await req('GET', '/admin/holidays', 'admin')).body.holidays.length, 1);
    const temp = await req('POST', '/admin/holidays', 'admin', { date: '2026-01-13', name: 'Temporary' });
    assert.equal((await req('DELETE', '/admin/holidays/' + temp.body.holiday._id, 'admin')).status, 204);
  });
  await t.test('submission deadlines and actual reply pause/resume API integration', async () => {
    const r = await req('POST', '/grievances', 'contractor', { package: String(p._id), category: 'Other', otherCategory: 'SLA verification', subject: 'SLA case', description: 'Test' });
    assert.equal(r.status, 201);
    const g = r.body.grievance, route = '/grievances/' + g._id;
    assert.equal(+new Date(g.currentDeadline), +deadline(new Date(g.submittedAt), 7, ['2026-01-12']));
    assert.equal(+new Date(g.acknowledgementDeadline), +deadline(new Date(g.submittedAt), 2, ['2026-01-12']));
    for (const status of ['Acknowledged', 'Under Review', 'Awaiting Contractor']) assert.equal((await req('PATCH', route + '/status', 'level1', { status, text: 'Request details' })).status, 200);
    const paused = await m.Grievance.findById(g._id);
    assert.ok(paused.pauseStartedAt);
    assert.equal(await checkEscalations(m, new Date('2030-01-01')), 0);
    const pauseStart = new Date(Date.now() - 5 * DAY);
    await m.Grievance.updateOne({ _id: g._id }, { pauseStartedAt: pauseStart });
    const reply = await req('POST', route + '/replies', 'contractor', { text: 'Details' });
    assert.equal(reply.status, 200);
    assert.equal(reply.body.grievance.status, 'Under Review');
    assert.equal(reply.body.grievance.pauseStartedAt, null);
    assert.equal(reply.body.grievance.originalDeadline, g.originalDeadline);
    assert.ok(new Date(reply.body.grievance.currentDeadline) > new Date(g.currentDeadline));
    await m.Grievance.updateOne({ _id: g._id }, { status: 'Closed' });
  });
  async function fixture(extra = {}) {
    const now = at('2026-01-09');
    return m.Grievance.create({ number: randomBytes(12).toString('hex'), contractor: users.contractor._id, company: company._id, package: p._id, category: 'Other', otherCategory: 'SLA verification', subject: 'Persisted SLA', description: 'Test', submittedAt: now, assignedOfficer: users.level1._id, routingSnapshot, ...initialSla(now, ['2026-01-12']), ...extra });
  }
  await t.test('two independent database clients and restart catch-up escalate exactly once per level', async () => {
    const g = await fixture();
    otherConnection = await mongoose.createConnection(uri).asPromise();
    const other = createModels(otherConnection, prefix);
    await Promise.all([checkEscalations(m, at('2026-01-15')), checkEscalations(other, at('2026-01-15'))]);
    let saved = await m.Grievance.findById(g._id);
    assert.equal(saved.level, 2);
    assert.equal(String(saved.assignedOfficer), String(users.level2._id));
    assert.match(saved.escalationReason, /Acknowledgement/);
    assert.equal(saved.slaHistory.filter(h => h.action === 'escalated').length, 1);
    await otherConnection.close(); otherConnection = await mongoose.createConnection(uri).asPromise();
    const restarted = createModels(otherConnection, prefix);
    const nextTime = new Date(+saved.currentDeadline + 1);
    // A fresh Node process has no timers, models or state from the previous check.
    const { promisify } = require('node:util');
    const { execFile } = require('node:child_process');
    await promisify(execFile)(process.execPath, ['-e', `
      const mongoose = require('mongoose');
      const { createModels } = require('./src/models');
      const { checkEscalations } = require('./src/services/escalation');
      (async () => {
        const c = await mongoose.createConnection(process.env.MONGODB_URI).asPromise();
        try { await checkEscalations(createModels(c, process.argv[1]), new Date(process.argv[2])); }
        finally { await c.close(); }
      })().catch(() => { process.exitCode = 1; });
    `, prefix, nextTime.toISOString()], { cwd: require('node:path').join(__dirname, '..'), timeout: 15000 });
    saved = await m.Grievance.findById(g._id);
    assert.equal(saved.level, 3);
    assert.equal(String(saved.assignedOfficer), String(users.level3._id));
    await Promise.all([checkEscalations(m, new Date(+saved.currentDeadline + 1)), checkEscalations(restarted, new Date(+saved.currentDeadline + 1))]);
    saved = await m.Grievance.findById(g._id);
    assert.equal(saved.breached, true);
    assert.equal(saved.slaHistory.filter(h => h.action === 'escalated').length, 2);
    assert.equal(saved.slaHistory.filter(h => h.action === 'breached').length, 1);
    assert.equal(+saved.originalDeadline, +g.originalDeadline);
    assert.equal(await checkEscalations(restarted, new Date('2030-01-01')), 0);
  });
  await t.test('resolution deadline, exact boundary, legacy and terminal exclusions', async () => {
    const g = await fixture({ status: 'Under Review' });
    assert.equal(await checkEscalations(m, g.currentDeadline), 0);
    await checkEscalations(m, new Date(+g.currentDeadline + 1));
    assert.equal((await m.Grievance.findById(g._id)).level, 2);
    await m.Grievance.updateOne({ _id: g._id }, { status: 'Closed' });
    const safe = [];
    for (const status of ['Resolved', 'Closed', 'Awaiting Contractor']) safe.push(await fixture({ status }));
    safe.push(await fixture({ currentDeadline: undefined, originalDeadline: undefined }));
    await checkEscalations(m, new Date('2030-01-01'));
    for (const record of safe) assert.equal((await m.Grievance.findById(record._id)).level, 1);
  });
});
