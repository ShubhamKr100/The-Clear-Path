const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomBytes } = require('node:crypto');
const path = require('node:path');
const { createModels } = require('../src/models');
const { hashPassword } = require('../src/security');
const { createApp } = require('../src/app');

test('Step 16 PDF, rating and scoped CSV features', async t => {
  require('dotenv').config({ path: path.join(__dirname, '../.env') });
  const connection = await mongoose.createConnection(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 }).asPromise();
  const prefix = 'tcp_step16_test_' + randomBytes(8).toString('hex') + '_';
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
  const companies = await models.Company.create([{ name: 'Step16 Company A' }, { name: 'Step16 Company B' }]);
  const packageDoc = await models.Package.create({ code: 'STEP16-P', name: 'Step16 Package', companies: companies.map(company => company._id) });
  const password = 'Step16-test-password!';
  const passwordHash = await hashPassword(password);
  const users = {};
  for (const role of ['admin', 'level1', 'level2', 'level3']) users[role] = await models.User.create({ name: role, email: `${role}@step16.test`, passwordHash, role });
  users.contractor = await models.User.create({ name: 'contractor', email: 'contractor@step16.test', passwordHash, role: 'contractor', company: companies[0]._id });
  users.other = await models.User.create({ name: 'other', email: 'other@step16.test', passwordHash, role: 'contractor', company: companies[1]._id });

  server = await new Promise(resolve => { const value = createApp(models).listen(0, '127.0.0.1', () => resolve(value)); });
  const tokens = {};
  const request = async (method, route, role, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${route}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(role && tokens[role] ? { Authorization: `Bearer ${tokens[role]}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    const text = await response.text();
    let parsed; try { parsed = JSON.parse(text); } catch { parsed = text; }
    return { status: response.status, body: parsed, headers: response.headers };
  };
  const raw = async (method, route, role, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${route}`, {
      method,
      headers: { ...(role && tokens[role] ? { Authorization: `Bearer ${tokens[role]}` } : {}), ...(body ? { 'Content-Type': 'application/json', body: JSON.stringify(body) } : {}) }
    });
    return { status: response.status, headers: response.headers, body: Buffer.from(await response.arrayBuffer()) };
  };
  for (const [role, user] of Object.entries(users)) {
    const login = await request('POST', '/auth/login', null, { email: user.email, password });
    assert.equal(login.status, 200);
    tokens[role] = login.body.token;
  }
  const routing = { package: String(packageDoc._id), category: 'Other', level1: String(users.level1._id), level2: String(users.level2._id), level3: String(users.level3._id) };
  assert.equal((await request('PUT', '/admin/routing-rules', 'admin', routing)).status, 200);

  const create = await request('POST', '/grievances', 'contractor', { package: String(packageDoc._id), category: 'Other', subject: 'Step16 closed grievance', description: 'PDF and rating fixture' });
  assert.equal(create.status, 201);
  const grievance = create.body.grievance;
  const route = `/grievances/${grievance._id}`;
  const transition = (status, text) => request('PATCH', `${route}/status`, 'level1', { status, ...(text ? { text } : {}) });
  assert.equal((await transition('Acknowledged')).status, 200);
  assert.equal((await transition('Under Review')).status, 200);
  assert.equal((await transition('Resolved', 'Resolution confirmed for Step 16')).status, 200);
  assert.equal((await request('PATCH', `${route}/status`, 'contractor', { status: 'Closed' })).status, 200);

  await t.test('PDF acknowledgement is valid and scoped', async () => {
    const pdf = await raw('GET', `${route}/acknowledgement.pdf`, 'contractor');
    assert.equal(pdf.status, 200);
    assert.match(pdf.headers.get('content-type'), /application\/pdf/);
    assert.equal(pdf.body.subarray(0, 8).toString(), '%PDF-1.4');
    assert.ok(pdf.body.includes(Buffer.from(grievance.number)));
    assert.ok(pdf.body.includes(Buffer.from('STEP16-P')));
    assert.equal((await raw('GET', `${route}/acknowledgement.pdf`, 'other')).status, 404);
  });

  await t.test('rating is restricted and cannot be duplicated', async () => {
    const rating = await request('POST', `${route}/rating`, 'contractor', { rating: 5, comment: 'Resolution accepted' });
    assert.equal(rating.status, 201);
    assert.equal(rating.body.grievance.satisfactionRating.value, 5);
    assert.equal((await request('POST', `${route}/rating`, 'contractor', { rating: 4 })).status, 409);
    assert.equal((await request('POST', `${route}/rating`, 'other', { rating: 1 })).status, 404);
    assert.equal((await request('POST', `${route}/rating`, 'level1', { rating: 1 })).status, 403);
  });

  await t.test('CSV export is scoped and excludes private fields', async () => {
    const other = await request('POST', '/grievances', 'other', { package: String(packageDoc._id), category: 'Other', subject: 'Step16 other company', description: 'Scoped export fixture' });
    assert.equal(other.status, 201);
    const ownerCsv = await raw('GET', '/grievances/export.csv', 'contractor');
    assert.equal(ownerCsv.status, 200);
    const csv = ownerCsv.body.toString('utf8');
    assert.match(csv, /Remaining SLA working days/);
    assert.ok(csv.includes(grievance.number));
    assert.ok(!csv.includes(other.body.grievance.number));
    assert.ok(!csv.includes('privateNotes'));
    assert.ok(!csv.includes('internalAttachments'));
    const otherCsv = await raw('GET', '/grievances/export.csv', 'other');
    assert.equal(otherCsv.status, 200);
    assert.ok(otherCsv.body.toString('utf8').includes(other.body.grievance.number));
    assert.ok(!otherCsv.body.toString('utf8').includes(grievance.number));
  });
});
