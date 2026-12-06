const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomBytes } = require('node:crypto');
const { createModels, ROLES } = require('../src/models');
const { hashPassword, verifyPassword, grievanceFilter, allowRoles, authenticate } = require('../src/security');
const { createApp } = require('../src/app');

test('password hashing uses salts, verifies correctly and rejects weak passwords', async () => {
  const first = await hashPassword('Test-only-password!');
  assert.notEqual(first, await hashPassword('Test-only-password!'));
  assert.equal(await verifyPassword('Test-only-password!', first), true);
  assert.equal(await verifyPassword('incorrect', first), false);
  await assert.rejects(hashPassword('short'));
});

test('MongoDB authentication, role checks and company isolation', async t => {
  require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });
  assert.ok(process.env.MONGODB_URI, 'Configure backend/.env for database integration tests');
  const connection = await mongoose.createConnection(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 }).asPromise();
  const prefix = 'tcp_step1_test_' + randomBytes(8).toString('hex') + '_';
  const models = createModels(connection, prefix);
  let server;
  t.after(async () => {
    if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    try {
      for (const model of Object.values(models)) {
        assert.ok(model.collection.name.startsWith(prefix));
        await model.collection.drop().catch(error => { if (error.code !== 26) throw error; });
      }
    } finally { await connection.close(); }
  });
  await Promise.all(Object.values(models).map(model => model.init()));
  const companies = await models.Company.create([{ name: 'Test A' }, { name: 'Test B' }]);
  const passwordHash = await hashPassword('Test-only-password!');
  const users = [];
  for (const role of ROLES) users.push(await models.User.create({ name: role, email: role + '@test.invalid', role, passwordHash, company: role === 'contractor' ? companies[0]._id : undefined }));
  await assert.rejects(models.User.create({ name: 'Invalid', email: 'invalid@test.invalid', role: 'contractor', passwordHash }));
  await assert.rejects(models.User.create({ name: 'Duplicate', email: users[0].email, role: 'admin', passwordHash }));
  const app = createApp(models);
  // Test-only endpoints exercise the exact middleware future grievance routes will use.
  const express = require('express');
  const probe = express();
  probe.get('/scope', authenticate(models), (req, res) => res.json(grievanceFilter(req.user)));
  probe.get('/private-notes', authenticate(models), allowRoles('level1', 'level2', 'level3'), (req, res) => res.json({ allowed: true }));
  probe.use(app);
  server = await new Promise(resolve => { const listener = probe.listen(0, '127.0.0.1', () => resolve(listener)); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const request = (path, token, body) => fetch(base + path, { method: body ? 'POST' : 'GET', headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert.equal((await request('/api/health')).status, 200);
  assert.equal((await request('/api/auth/me')).status, 401);
  assert.equal((await request('/api/auth/login', null, { email: users[0].email, password: 'wrong' })).status, 401);
  const tokens = {};
  for (const user of users) {
    const response = await request('/api/auth/login', null, { email: user.email, password: 'Test-only-password!' });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.user.passwordHash, undefined);
    tokens[user.role] = body.token;
    assert.equal((await request('/api/auth/me', body.token)).status, 200);
    assert.equal((await request('/api/admin/users', body.token)).status, user.role === 'admin' ? 200 : 403);
  }
  assert.equal((await request('/private-notes', tokens.contractor)).status, 403);
  assert.equal((await request('/private-notes', tokens.level1)).status, 200);
  const filter = await (await request('/scope', tokens.contractor)).json();
  assert.equal(filter.company, String(companies[0]._id));
  assert.notEqual(filter.company, String(companies[1]._id));
  const packageRecord = await models.Package.create({ code: 'TEST', name: 'Test package' });
  const routingSnapshot = { level1: users[1]._id, level2: users[2]._id, level3: users[3]._id };
  const otherGrievance = await models.Grievance.create({ number: 'TEST-OTHER', contractor: users[0]._id, company: companies[1]._id, package: packageRecord._id, category: 'Other', subject: 'Test', description: 'Isolation test', submittedAt: new Date(), assignedOfficer: users[1]._id, routingSnapshot });
  assert.equal(await models.Grievance.findOne({ _id: otherGrievance._id, ...filter }), null);
  const created = await request('/api/admin/users', tokens.admin, { name: 'New contractor', email: 'new@test.invalid', password: 'Test-only-password!', role: 'contractor', company: companies[1]._id });
  assert.equal(created.status, 201);
  assert.equal(await models.AuditLog.countDocuments({ action: 'user.created' }), 1);
  assert.equal((await request('/api/auth/logout', tokens.contractor, {})).status, 204);
  assert.equal((await request('/api/auth/me', tokens.contractor)).status, 401);
  await models.Session.updateMany({ user: users[1]._id }, { expiresAt: new Date(0) });
  assert.equal((await request('/api/auth/me', tokens.level1)).status, 401);
  await models.User.updateOne({ _id: users[2]._id }, { active: false });
  assert.equal((await request('/api/auth/me', tokens.level2)).status, 401);
});
