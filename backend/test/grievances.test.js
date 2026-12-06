const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomBytes } = require('node:crypto');
const { createModels } = require('../src/models');
const { hashPassword } = require('../src/security');
const { createApp } = require('../src/app');

test('Step 2 real MongoDB API workflows and isolation', async t => {
  require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });
  const connection = await mongoose.createConnection(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 }).asPromise();
  const prefix = 'tcp_step2_test_' + randomBytes(8).toString('hex') + '_';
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
  const p = await m.Package.create({ code: 'P', name: 'Package', companies: companies.map(c => c._id) });
  const blocked = await m.Package.create({ code: 'X', name: 'Other', companies: [companies[1]._id] });
  const users = {}, tokens = {};
  const passwordHash = await hashPassword('Test-only-password!');
  for (const key of ['admin', 'contractor', 'other', 'level1', 'level2', 'level3', 'alternate']) {
    users[key] = await m.User.create({ name: key, email: key + '@example.test', passwordHash, role: ['other'].includes(key) ? 'contractor' : key === 'alternate' ? 'level1' : key, company: key === 'contractor' ? companies[0]._id : key === 'other' ? companies[1]._id : undefined });
  }
  server = await new Promise(resolve => { const s = createApp(m).listen(0, '127.0.0.1', () => resolve(s)); });
  const request = async (method, path, role, body) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(tokens[role] ? { Authorization: 'Bearer ' + tokens[role] } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.text();
    let value; try { value = JSON.parse(data); } catch { value = data; }
    return { status: response.status, body: value };
  };
  for (const key of Object.keys(users)) {
    const login = await request('POST', '/auth/login', null, { email: users[key].email, password: 'Test-only-password!' });
    assert.equal(login.status, 200); tokens[key] = login.body.token;
  }
  const rule = { package: String(p._id), category: 'Other', level1: String(users.level1._id), level2: String(users.level2._id), level3: String(users.level3._id) };
  const input = { package: String(p._id), category: 'Other', otherCategory: 'Payment administration', title: 'Unpaid running bill', description: 'Payment remains pending', amount: 1000000, relatedReference: 'BILL-1' };
  let gid;
  await t.test('routing validation, submission, ownership and scoped listing', async () => {
    assert.equal((await request('GET', '/grievances')).status, 401);
    assert.equal((await request('PUT', '/admin/routing-rules', 'contractor', rule)).status, 403);
    assert.equal((await request('PUT', '/admin/routing-rules', 'admin', { ...rule, level2: rule.level1 })).status, 400);
    assert.equal((await request('POST', '/grievances', 'contractor', input)).status, 409);
    assert.equal((await request('PUT', '/admin/routing-rules', 'admin', rule)).status, 200);
    assert.equal((await request('POST', '/grievances', 'level1', input)).status, 403);
    assert.equal((await request('POST', '/grievances', 'contractor', { ...input, package: String(blocked._id) })).status, 403);
    assert.equal((await request('POST', '/grievances', 'contractor', { ...input, company: String(companies[1]._id) })).status, 403);
    assert.equal((await request('POST', '/grievances', 'contractor', { ...input, assignedOfficer: rule.level2 })).status, 400);
    const created = await request('POST', '/grievances', 'contractor', input);
    assert.equal(created.status, 201); gid = created.body.grievance._id;
    assert.equal(created.body.grievance.assignedOfficer, rule.level1);
    assert.equal(created.body.grievance.level, 1); // No unassigned Variant A.
    assert.equal((await request('GET', '/grievances/' + gid, 'other')).status, 404);
    assert.equal((await request('GET', '/grievances/' + gid, 'level2')).status, 404);
    assert.equal((await request('GET', '/grievances', 'other')).body.grievances.length, 0);
    assert.equal((await request('GET', '/grievances/' + gid, 'level1')).status, 200);
  });
  await t.test('duplicates are contractor-specific and links remain explicit', async () => {
    const query = { package: input.package, category: input.category, subject: input.title };
    assert.equal((await request('POST', '/grievances/duplicates', 'contractor', query)).body.duplicates.length, 1);
    assert.equal((await request('POST', '/grievances/duplicates', 'other', query)).body.duplicates.length, 0);
    const linked = await request('POST', '/grievances', 'contractor', { ...input, linkedGrievance: gid });
    assert.equal(linked.status, 201);
    assert.equal(linked.body.grievance.linkedGrievance, gid);
    assert.notEqual(linked.body.grievance.number, (await m.Grievance.findById(gid)).number);
    await m.Grievance.updateMany({}, { submittedAt: new Date(Date.now() - 31 * 86400000) });
    assert.equal((await request('POST', '/grievances/duplicates', 'contractor', query)).body.duplicates.length, 0);
  });
  await t.test('routing edits do not reassign existing cases', async () => {
    assert.equal((await request('PUT', '/admin/routing-rules', 'admin', { ...rule, level1: String(users.alternate._id) })).status, 200);
    const fresh = await request('POST', '/grievances', 'contractor', input);
    assert.equal(fresh.body.grievance.assignedOfficer, String(users.alternate._id));
    const original = await m.Grievance.findById(gid);
    assert.equal(String(original.routingSnapshot.level1), rule.level1);
    assert.equal((await request('GET', '/grievances/' + gid, 'alternate')).status, 404);
  });
  await t.test('status validation, concurrent acknowledgement, replies and disputes', async () => {
    const route = '/grievances/' + gid;
    const status = (role, value, text) => request('PATCH', route + '/status', role, { status: value, ...(text ? { text } : {}) });
    assert.equal((await status('contractor', 'Acknowledged')).status, 403);
    assert.equal((await status('level1', 'Resolved', 'Done')).status, 409);
    const concurrent = await Promise.all([status('level1', 'Acknowledged'), status('level1', 'Acknowledged')]);
    assert.deepEqual(concurrent.map(r => r.status).sort(), [200, 409]);
    assert.equal((await status('level1', 'Under Review')).status, 200);
    assert.equal((await status('level1', 'Awaiting Contractor')).status, 400);
    assert.equal((await status('level1', 'Awaiting Contractor', 'Provide invoice')).status, 200);
    const reply = await request('POST', route + '/replies', 'contractor', { text: 'Invoice provided' });
    assert.equal(reply.body.grievance.status, 'Under Review');
    assert.equal((await status('level1', 'Resolved', 'Payment released')).status, 200);
    assert.equal((await request('POST', route + '/reopen', 'contractor', { text: 'Not received' })).body.grievance.status, 'Reopened');
    assert.equal((await status('level1', 'Under Review')).status, 200);
    assert.equal((await status('level1', 'Resolved', 'Bank confirmed')).status, 200);
    await m.Grievance.updateOne({ _id: gid }, { resolvedAt: new Date(Date.now() - 11 * 86400000) });
    assert.equal((await request('POST', route + '/reopen', 'contractor', { text: 'Late dispute' })).status, 409);
    assert.equal((await status('contractor', 'Closed')).status, 200);
    assert.equal((await request('POST', route + '/replies', 'contractor', { text: 'Late reply' })).status, 409);
  });
  await t.test('attachment validation and private download protection', async () => {
    const fresh = await request('POST', '/grievances', 'contractor', input);
    const route = '/grievances/' + fresh.body.grievance._id + '/attachments';
    const file = { name: 'invoice.pdf', mime: 'application/pdf', base64: Buffer.from('%PDF-1.4\nTest fixture').toString('base64') };
    assert.equal((await request('POST', route, 'other', file)).status, 404);
    assert.equal((await request('POST', route, 'contractor', { ...file, internal: true })).status, 403);
    assert.equal((await request('POST', route, 'contractor', { ...file, name: '../secret.pdf' })).status, 400);
    assert.equal((await request('POST', route, 'contractor', { ...file, base64: Buffer.from('fake').toString('base64') })).status, 400);
    assert.equal((await request('POST', route, 'contractor', { ...file, base64: Buffer.alloc(1024 * 1024 + 1).toString('base64') })).status, 413);
    const publicFile = await request('POST', route, 'contractor', file);
    assert.equal(publicFile.status, 201);
    assert.equal((await request('GET', route + '/' + publicFile.body.attachment._id, 'contractor')).status, 200);
    const secret = await request('POST', route, 'alternate', { ...file, internal: true });
    assert.equal(secret.status, 201);
    assert.equal((await request('GET', route + '/' + secret.body.attachment._id, 'contractor')).status, 404);
    assert.equal((await request('GET', route + '/' + secret.body.attachment._id, 'alternate')).status, 200);
    assert.equal((await request('GET', route, 'contractor')).body.attachments.length, 1);
    assert.equal((await request('GET', route + '/' + publicFile.body.attachment._id, 'other')).status, 404);
  });
});
