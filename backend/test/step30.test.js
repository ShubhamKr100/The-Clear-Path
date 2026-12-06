const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomBytes } = require('node:crypto');
const { createModels } = require('../src/models');
const { nextGrievanceNumber } = require('../src/routes/grievances');
const { displayReference, legacyId, notificationDisplay } = require('../src/services/reference');
const { digest } = require('../src/security');
const { createApp } = require('../src/app');

test('Step 30 grievance references are atomic, readable, and preserve legacy values', async t => {
  require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });
  const connection = await mongoose.createConnection(process.env.MONGODB_URI, { dbName: 'tcp_reference_test_' + randomBytes(12).toString('hex'), serverSelectionTimeoutMS: 5000 }).asPromise();
  const prefix = 'tcp_step30_test_' + randomBytes(8).toString('hex') + '_';
  const models = createModels(connection, prefix);
  t.after(async () => {
    for (const model of Object.values(models)) await model.collection.drop().catch(error => { if (error.code !== 26) throw error; });
    await connection.close();
  });
  await Promise.all(Object.values(models).map(model => model.init()));
  await models.Grievance.collection.insertOne({ number: 'TCP-2026-0009' });
  await models.Grievance.collection.insertOne({ number: 'TCP-legacy-uuid' });
  const generated = await Promise.all(Array.from({ length: 8 }, () => nextGrievanceNumber(models, new Date('2026-12-04T12:00:00.000Z'))));
  assert.equal(new Set(generated).size, 8);
  assert.ok(generated.every(value => /^TCP-2026-\d{4}$/.test(value)));
  assert.ok(generated.includes('TCP-2026-0010'));
  assert.deepEqual(generated.sort(), Array.from({ length: 8 }, (_, i) => 'TCP-2026-' + String(10 + i).padStart(4, '0')));
  assert.equal(displayReference({ number: generated[0] }), generated[0]);
  await models.Grievance.collection.insertMany([{ number: 'TCP-2026-9999' }, { number: 'TCP-2026-10000' }]);
  assert.equal(await nextGrievanceNumber(models, new Date('2026-12-04')), 'TCP-2026-10001');
  assert.equal((await models.Grievance.findOne({ number: 'TCP-legacy-uuid' })).number, 'TCP-legacy-uuid');

  const number = 'TCP-b02f0ff4-5e46-4536-be11-03afcc092329';
  const { insertedId: _id } = await models.Grievance.collection.insertOne({ number, subject: 'Historical case' });
  const reference = displayReference({ _id, number });
  assert.equal(legacyId(reference), String(_id));
  assert.notEqual(displayReference({ number, _id: new mongoose.Types.ObjectId() }), reference);
  assert.equal(notificationDisplay({ grievance: _id, message: 'Grievance ' + number + ': submitted' }).message, 'Grievance ' + reference + ': submitted');

  const admin = await models.User.create({ name: 'Admin', email: 'admin@reference.test', passwordHash: 'unused', role: 'admin' });
  const token = randomBytes(32).toString('hex');
  await models.Session.create({ user: admin._id, tokenHash: digest(token), expiresAt: new Date(Date.now() + 60000) });
  const server = await new Promise(resolve => {
    const listener = createApp(models).listen(0, '127.0.0.1', () => resolve(listener));
  });
  try {
    const get = async path => {
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/grievances' + path, { headers: { Authorization: 'Bearer ' + token } });
      assert.equal(response.status, 200);
      return response.json();
    };
    for (const search of [number, reference]) {
      const { grievances } = await get('?search=' + encodeURIComponent(search));
      assert.deepEqual(grievances.map(row => row._id), [String(_id)]);
      const { grievance } = await get('/' + grievances[0]._id);
      assert.equal(grievance.number, number);
      assert.equal(grievance.displayReference, reference);
    }
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
