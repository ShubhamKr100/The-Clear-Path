const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomBytes } = require('node:crypto');
const { createModels } = require('../src/models');
const { hashPassword } = require('../src/security');
const { createApp } = require('../src/app');
const { makeEvent, publishEvents } = require('../src/services/events');
const { checkClosures } = require('../src/services/closure');
const { checkLifecycle, startEscalationWorker } = require('../src/services/escalation');
const { deadline } = require('../src/services/sla');

test('Step 4 activity, privacy, closure and recovery against MongoDB', async t => {
  require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });
  const connection = await mongoose.createConnection(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 }).asPromise();
  const prefix = 'tcp_step4_test_' + randomBytes(8).toString('hex') + '_';
  const m = createModels(connection, prefix);
  let server;
  t.after(async () => {
    if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    try { for (const model of Object.values(m)) {
      assert.ok(model.collection.name.startsWith(prefix));
      await model.collection.drop().catch(e => { if (e.code !== 26) throw e; });
    } } finally { await connection.close(); }
  });
  await Promise.all(Object.values(m).map(model => model.init()));
  assert.equal((await connection.db.command({ ping: 1 })).ok, 1);
  const companies = await m.Company.create([{ name: 'A' }, { name: 'B' }]);
  const p = await m.Package.create({ code: 'ACT', name: 'Activity', companies: companies.map(c => c._id) });
  const passwordHash = await hashPassword('Test-only-password!');
  const users = {}, tokens = {};
  for (const key of ['contractor', 'other', 'level1', 'level2', 'level3', 'admin']) users[key] = await m.User.create({ name: key, email: key + '@activity.test', passwordHash, role: key === 'other' ? 'contractor' : key, company: ['contractor', 'other'].includes(key) ? companies[key === 'other' ? 1 : 0]._id : undefined });
  const routingSnapshot = { level1: users.level1._id, level2: users.level2._id, level3: users.level3._id };
  await m.RoutingRule.create({ package: p._id, category: 'Other', ...routingSnapshot });
  server = await new Promise(resolve => { const s = createApp(m).listen(0, '127.0.0.1', () => resolve(s)); });
  async function req(method, path, role, body) {
    const r = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(tokens[role] ? { Authorization: 'Bearer ' + tokens[role] } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const content = await r.text();
    let data; try { data = JSON.parse(content); } catch { data = content; }
    return { status: r.status, body: data };
  }
  for (const role of Object.keys(users)) {
    const login = await req('POST', '/auth/login', role, { email: users[role].email, password: 'Test-only-password!' });
    assert.equal(login.status, 200); tokens[role] = login.body.token;
  }
  let gid;
  await t.test('submission creates recipient-specific in-app and email records; users cannot read others', async () => {
    const submitted = await req('POST', '/grievances', 'contractor', { package: String(p._id), category: 'Other', subject: 'Activity test', description: 'Description' });
    assert.equal(submitted.status, 201); gid = submitted.body.grievance._id;
    const records = await m.NotificationOutbox.find({ grievance: gid });
    assert.equal(records.length, 4);
    assert.deepEqual([...new Set(records.map(n => String(n.recipient)))].sort(), [String(users.contractor._id), String(users.level1._id)].sort());
    assert.equal(records.filter(n => n.channel === 'email').length, 2);
    assert.equal((await req('GET', '/notifications')).status, 401);
    assert.equal((await req('GET', '/notifications', 'other')).body.notifications.length, 0);
    const list = await req('GET', '/notifications', 'contractor');
    const nid = list.body.notifications[0]._id;
    assert.equal((await req('PATCH', '/notifications/' + nid + '/read', 'other', {})).status, 404);
    const read = await req('PATCH', '/notifications/' + nid + '/read', 'contractor', {});
    assert.ok(read.body.notification.readAt);
    assert.equal((await req('PATCH', '/notifications/' + nid + '/read', 'contractor', {})).body.notification.readAt, read.body.notification.readAt);
    const history = await req('GET', '/grievances/' + gid + '/audit', 'contractor');
    assert.equal(history.body.history[0].action, 'submitted');
    assert.equal(history.body.history[0].next.subject, 'Activity test');
    assert.equal((await req('GET', '/grievances/' + gid + '/audit', 'other')).status, 404);
    assert.equal((await req('DELETE', '/grievances/' + gid + '/audit', 'admin')).status, 404);
  });
  await t.test('private notes and attachments cannot leak in APIs, audits or notifications', async () => {
    const path = '/grievances/' + gid;
    const secret = 'Confidential engineer assessment';
    assert.equal((await req('POST', path + '/notes', 'contractor', { text: secret })).status, 403);
    assert.equal((await req('GET', path + '/notes', 'contractor')).status, 403);
    assert.equal((await req('GET', path + '/notes', 'level2')).status, 404);
    assert.equal((await req('POST', path + '/notes', 'level1', { text: '' })).status, 400);
    assert.equal((await req('POST', path + '/notes', 'level1', { text: secret })).status, 201);
    assert.equal((await req('GET', path + '/notes', 'level1')).body.notes[0].text, secret);
    const attachment = await req('POST', path + '/attachments', 'level1', { name: 'internal.pdf', mime: 'application/pdf', base64: Buffer.from('%PDF-1.4\nFixture').toString('base64'), internal: true });
    assert.equal(attachment.status, 201);
    assert.equal((await req('GET', path + '/attachments/' + attachment.body.attachment._id, 'contractor')).status, 404);
    assert.equal((await req('GET', path + '/attachments/' + attachment.body.attachment._id, 'level1')).status, 200);
    for (const endpoint of [path, '/grievances', path + '/audit', path + '/attachments', '/notifications']) {
      const response = await req('GET', endpoint, 'contractor');
      const json = JSON.stringify(response.body);
      assert.equal(json.includes(secret), false);
      assert.equal(json.includes('internal.pdf'), false);
      assert.equal(json.includes('internal.note'), false);
      assert.equal(json.includes('internal.attachment'), false);
    }
    assert.equal((await m.NotificationOutbox.find({ recipient: users.contractor._id, grievance: gid })).length, 2);
    assert.ok((await req('GET', path + '/audit', 'level1')).body.history.some(h => h.action === 'internal.note.added'));
  });
  await t.test('status, replies, resolution and reopening create auditable events and preserve dispute rules', async () => {
    const path = '/grievances/' + gid;
    for (const status of ['Acknowledged', 'Under Review', 'Awaiting Contractor']) assert.equal((await req('PATCH', path + '/status', 'level1', { status, text: 'Response' })).status, 200);
    assert.equal((await req('POST', path + '/replies', 'contractor', { text: 'Contractor response' })).status, 200);
    const resolved = await req('PATCH', path + '/status', 'level1', { status: 'Resolved', text: 'Resolution' });
    assert.equal(resolved.status, 200);
    assert.equal(+new Date(resolved.body.grievance.closureDeadline), +deadline(new Date(resolved.body.grievance.resolvedAt), 10));
    assert.equal((await req('POST', path + '/reopen', 'contractor', { text: 'Dispute' })).status, 200);
    assert.equal(await checkClosures(m, new Date('2040-01-01')), 0);
    const history = (await req('GET', path + '/audit', 'contractor')).body.history;
    for (const action of ['status.changed', 'replied', 'resolved', 'reopened']) assert.ok(history.some(h => h.action === action));
    const resolvedAudit = history.find(h => h.action === 'resolved');
    assert.equal(resolvedAudit.previous.status, 'Under Review');
    assert.equal(resolvedAudit.next.status, 'Resolved');
    assert.equal(resolvedAudit.actor, String(users.level1._id));
    // Keep this unrelated fixture out of subsequent historical lifecycle scans.
    await m.Grievance.updateOne({ _id: gid }, { status: 'Closed' });
  });
  async function fixture(extra = {}) {
    return m.Grievance.create({ number: randomBytes(12).toString('hex'), contractor: users.contractor._id, company: companies[0]._id, package: p._id, category: 'Other', subject: 'Closure fixture', description: 'Fixture', submittedAt: new Date('2026-01-01'), assignedOfficer: users.level1._id, routingSnapshot, ...extra });
  }
  await t.test('10 working days exclude holidays/weekends; concurrent closure happens only once', async () => {
    const resolvedAt = new Date('2026-01-09T17:00:00+05:30');
    await m.Holiday.create({ date: '2026-01-12', name: 'Test holiday' });
    const due = deadline(resolvedAt, 10, ['2026-01-12']);
    assert.equal(+due, +new Date('2026-01-23T18:00:00+05:30'));
    const g = await fixture({ status: 'Resolved', resolvedAt, closureDeadline: due });
    assert.equal(await checkClosures(m, due), 0);
    const now = new Date(+due + 1);
    const results = await Promise.all([checkClosures(m, now), checkClosures(m, now)]);
    assert.equal(results.reduce((a, b) => a + b), 1);
    await Promise.all([publishEvents(m), publishEvents(m)]);
    assert.equal((await m.Grievance.findById(g._id)).status, 'Closed');
    assert.equal(await m.AuditLog.countDocuments({ entityId: g._id, action: 'automatically.closed' }), 1);
    assert.equal(await m.NotificationOutbox.countDocuments({ grievance: g._id }), 4);
    assert.equal(await checkClosures(m, now), 0);
  });
  await t.test('escalation retries do not duplicate notifications and new officer receives them', async () => {
    const g = await fixture({ status: 'Under Review', currentDeadline: new Date('2026-01-09T18:00:00+05:30') });
    const now = new Date('2026-01-10T10:00:00+05:30');
    await Promise.all([checkLifecycle(m, now), checkLifecycle(m, now)]);
    await checkLifecycle(m, now);
    assert.equal(await m.AuditLog.countDocuments({ entityId: g._id, action: 'escalated' }), 1);
    const notices = await m.NotificationOutbox.find({ grievance: g._id });
    assert.equal(notices.length, 4);
    assert.deepEqual([...new Set(notices.map(n => String(n.recipient)))].sort(), [String(users.contractor._id), String(users.level2._id)].sort());
    await m.Grievance.updateOne({ _id: g._id }, { status: 'Closed' });
  });
  await t.test('new Node process recovers overdue closure and partially delivered events without duplicates', async () => {
    const g = await fixture({ status: 'Resolved', resolvedAt: new Date('2026-01-09'), closureDeadline: new Date('2026-01-23') });
    const event = makeEvent(g, users.level1._id, 'resolved', { status: 'Under Review' }, { status: 'Resolved' });
    await m.Grievance.updateOne({ _id: g._id }, { $push: { events: event } });
    // Simulate interruption after audit insertion but before outbox completion.
    await m.AuditLog.create({ eventKey: event.key, actor: event.actor, action: event.action, entity: 'Grievance', entityId: g._id, previous: event.previous, next: event.next, at: event.at });
    const { promisify } = require('node:util');
    const { execFile } = require('node:child_process');
    const script = `const mongoose=require('mongoose'); const {createModels}=require('./src/models'); const {checkLifecycle}=require('./src/services/escalation'); (async()=>{const c=await mongoose.createConnection(process.env.MONGODB_URI).asPromise();try {await checkLifecycle(createModels(c,process.argv[1]),new Date('2026-02-01'));}finally{await c.close();}})().catch(()=>{process.exitCode=1;});`;
    await promisify(execFile)(process.execPath, ['-e', script, prefix], { cwd: require('node:path').join(__dirname, '..'), timeout: 15000 });
    assert.equal((await m.Grievance.findById(g._id)).status, 'Closed');
    assert.equal(await m.AuditLog.countDocuments({ eventKey: event.key }), 1);
    assert.equal(await m.AuditLog.countDocuments({ entityId: g._id, action: 'automatically.closed' }), 1);
    assert.equal(await m.NotificationOutbox.countDocuments({ grievance: g._id }), 8);
    await checkLifecycle(m, new Date('2026-02-01'));
    assert.equal(await m.NotificationOutbox.countDocuments({ grievance: g._id }), 8);
  });
  await t.test('background worker closes a legacy resolved fixture without deadline backfill or browser traffic', async () => {
    const legacy = await fixture({ status: 'Resolved', resolvedAt: new Date('2020-01-01') });
    const reopened = await fixture({ status: 'Reopened', resolvedAt: new Date('2020-01-01') });
    const stop = startEscalationWorker(m, 20);
    try {
      const end = Date.now() + 5000;
      while (Date.now() < end && !await m.AuditLog.exists({ entityId: legacy._id, action: 'automatically.closed' })) await new Promise(resolve => setTimeout(resolve, 20));
    } finally { await stop(); }
    const saved = await m.Grievance.findById(legacy._id);
    assert.equal(saved.status, 'Closed');
    assert.equal(saved.closureDeadline, undefined);
    assert.equal((await m.Grievance.findById(reopened._id)).status, 'Reopened');
    assert.equal(await m.AuditLog.countDocuments({ entityId: legacy._id, action: 'automatically.closed' }), 1);
    assert.equal(await m.NotificationOutbox.countDocuments({ grievance: legacy._id }), 4);
  });
});
