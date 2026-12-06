const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const mongoose = require('mongoose');
const { createModels } = require('../src/models');
const { digest } = require('../src/security');
const { createApp } = require('../src/app');
const { currentTime } = require('../src/services/clock');

test('admin development test clock persists across model recreation and rejects non-admin access', async t => {
  process.env.NODE_ENV = 'test';
  require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });
  const connection = await mongoose.createConnection(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 }).asPromise();
  const prefix = 'tcp_step6b_test_' + randomBytes(8).toString('hex') + '_';
  const models = createModels(connection, prefix);
  let server;
  t.after(async () => {
    if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    for (const model of Object.values(models)) await model.collection.drop().catch(error => { if (error.code !== 26) throw error; });
    await connection.close();
    delete process.env.NODE_ENV;
  });
  await Promise.all(Object.values(models).map(model => model.init()));
  const admin = await models.User.create({ name: 'Clock admin', email: 'clock-admin@test.example', passwordHash: 'unused', role: 'admin' });
  const contractor = await models.User.create({ name: 'Clock contractor', email: 'clock-contractor@test.example', passwordHash: 'unused', role: 'contractor', company: new mongoose.Types.ObjectId() });
  const adminToken = randomBytes(32).toString('hex');
  const contractorToken = randomBytes(32).toString('hex');
  await models.Session.create([
    { user: admin._id, tokenHash: digest(adminToken), expiresAt: new Date(Date.now() + 60000) },
    { user: contractor._id, tokenHash: digest(contractorToken), expiresAt: new Date(Date.now() + 60000) }
  ]);
  server = await new Promise(resolve => { const value = createApp(models).listen(0, '127.0.0.1', () => resolve(value)); });
  const request = (token, options = {}) => fetch(`http://127.0.0.1:${server.address().port}/api/admin/test-clock`, { ...options, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(options.headers || {}) } });
  const selected = '2026-01-09T11:30:00.000Z';
  const set = await request(adminToken, { method: 'PUT', body: JSON.stringify({ now: selected }) });
  assert.equal(set.status, 200);
  assert.equal((await set.json()).clock.now, selected);
  assert.equal((await currentTime(models)).toISOString(), selected);
  const recreated = createModels(connection, prefix);
  assert.equal((await currentTime(recreated)).toISOString(), selected);
  assert.equal((await request(contractorToken)).status, 403);
  assert.equal((await request(adminToken, { method: 'DELETE' })).status, 200);
  assert.equal((await (await request(adminToken)).json()).clock.enabled, false);
});

test('development test clock route is unavailable in production', async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const { createApp } = require('../src/app');
  const app = createApp({});
  const server = await new Promise(resolve => { const value = app.listen(0, '127.0.0.1', () => resolve(value)); });
  try { assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/api/admin/test-clock`)).status, 401); }
  finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); process.env.NODE_ENV = previous; }
});
