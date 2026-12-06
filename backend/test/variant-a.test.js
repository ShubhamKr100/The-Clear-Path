const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomBytes } = require('node:crypto');
const path = require('node:path');
const { createModels, CATEGORIES } = require('../src/models');
const { hashPassword } = require('../src/security');
const { createApp } = require('../src/app');

test('Variant A routes only amounts above ₹25 lakh directly to Level 2', async t => {
  require('dotenv').config({ path: path.join(__dirname, '../.env') });
  const connection = await mongoose.createConnection(process.env.MONGODB_URI, { dbName: "tcp_step32_" + randomBytes(12).toString("hex"), serverSelectionTimeoutMS: 5000 }).asPromise();
  const prefix = 'tcp_variant_a_test_' + randomBytes(8).toString('hex') + '_';
  const models = createModels(connection, prefix);
  let server;
  t.after(async () => {
    if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    for (const model of Object.values(models)) {
      assert.ok(model.collection.name.startsWith(prefix));
      await model.collection.drop().catch(error => { if (error.code !== 26) throw error; });
    }
    await connection.close();
  });
  await Promise.all(Object.values(models).map(model => model.init()));
  const company = await models.Company.create({ name: 'Variant A Company' });
  const packageDoc = await models.Package.create({ code: 'code 2', name: 'pakage 2', companies: [company._id] });
  const passwordHash = await hashPassword('Variant-A-test-password!');
  const users = {};
  for (const role of ['admin', 'level1', 'level2', 'level3']) users[role] = await models.User.create({ name: role, email: `${role}@variant-a.test`, passwordHash, role });
  users.contractor = await models.User.create({ name: 'contractor', email: 'contractor@variant-a.test', passwordHash, role: 'contractor', company: company._id });
  server = await new Promise(resolve => { const value = createApp(models).listen(0, '127.0.0.1', () => resolve(value)); });
  const tokens = {};
  const request = async (method, route, role, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${route}`, { method, headers: { 'Content-Type': 'application/json', ...(role && tokens[role] ? { Authorization: `Bearer ${tokens[role]}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await response.text();
    let parsed; try { parsed = JSON.parse(text); } catch { parsed = text; }
    return { status: response.status, body: parsed };
  };
  for (const [role, user] of Object.entries(users)) {
    const login = await request('POST', '/auth/login', null, { email: user.email, password: 'Variant-A-test-password!' });
    assert.equal(login.status, 200);
    tokens[role] = login.body.token;
  }
  const routing = { package: String(packageDoc._id), category: 'Payment delay', level1: String(users.level1._id), level2: String(users.level2._id), level3: String(users.level3._id) };
  const missing = await request('POST', '/grievances', 'contractor', { package: routing.package, category: routing.category, subject: 'Missing routing', description: 'Before admin setup' });
  assert.equal(missing.status, 409);
  assert.equal(missing.body.message, 'This project package is not yet configured for this grievance category. Please contact your administrator.');
  assert.equal((await request('PUT', '/admin/routing-rules', 'contractor', routing)).status, 403);
  for (const category of CATEGORIES) {
    assert.equal((await request('PUT', '/admin/routing-rules', 'admin', { ...routing, category })).status, 200);
  }
  const cases = [
    ['below threshold', 2499999, 1],
    ['at threshold', 2500000, 1],
    ['above threshold', 2500001, 2],
    ['missing amount', undefined, 1]
  ];
  for (const [label, amount, expectedLevel] of cases) {
    const input = { package: String(packageDoc._id), category: 'Payment delay', subject: `Variant A ${label}`, description: 'Isolated Variant A threshold fixture', ...(amount === undefined ? {} : { amount }) };
    const created = await request('POST', '/grievances', 'contractor', input);
    assert.equal(created.status, 201);
    const g = created.body.grievance;
    assert.equal(g.level, expectedLevel);
    assert.equal(g.assignedOfficer, String(users['level' + expectedLevel]._id));
    assert.equal(g.slaHistory[0].level, expectedLevel);
    assert.equal(Boolean(g.acknowledgementDeadline), expectedLevel === 1);
    const stored = await models.Grievance.findById(g._id).select('+events').lean();
    assert.equal(stored.level, expectedLevel);
    assert.equal(stored.assignedOfficer.toString(), String(users['level' + expectedLevel]._id));
    assert.equal(stored.routingSnapshot.level1.toString(), String(users.level1._id));
    assert.equal(stored.routingSnapshot.level2.toString(), String(users.level2._id));
    assert.equal(stored.events.some(event => event.action === 'escalated'), false);
  }
  const normal = await request('GET', '/grievances?search=Variant%20A%20below', 'contractor');
  const direct = await request('GET', '/grievances?search=Variant%20A%20above', 'contractor');
  assert.equal(normal.body.grievances[0].level, 1);
  assert.equal(direct.body.grievances[0].level, 2);
  assert.ok(new Date(direct.body.grievances[0].currentDeadline) < new Date(normal.body.grievances[0].currentDeadline));
});
