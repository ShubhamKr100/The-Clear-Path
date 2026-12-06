// Isolated browser QA only: real Express + Vite proxy + temporary Mongo collections.
const path = require('node:path');
const { createRequire } = require('node:module');
const backendRequire = createRequire(path.resolve(__dirname, '../../backend/package.json'));
const mongoose = backendRequire('mongoose');
const { randomBytes } = require('node:crypto');
const { createModels } = require('../../backend/src/models');
const { hashPassword } = require('../../backend/src/security');
const { createApp } = require('../../backend/src/app');
backendRequire('dotenv').config({ path: path.resolve(__dirname, '../../backend/.env') });
const prefix = 'tcp_step5_browser_' + randomBytes(8).toString('hex') + '_';
let connection, models, backend, vite, stopped = false, timer;
async function stop() {
  if (stopped) return; stopped = true; clearTimeout(timer);
  if (vite) await vite.close();
  if (backend) await new Promise(resolve => { backend.close(resolve); backend.closeAllConnections(); });
  if (models) for (const model of Object.values(models)) {
    if (!model.collection.name.startsWith(prefix)) throw new Error('Unsafe cleanup');
    await model.collection.drop().catch(e => { if (e.code !== 26) throw e; });
  }
  if (connection) await connection.close();
  console.log('Browser QA fixtures removed; listeners closed.');
  process.exit(0);
}
(async () => {
  connection = await mongoose.createConnection(process.env.MONGODB_URI).asPromise();
  models = createModels(connection, prefix);
  await Promise.all(Object.values(models).map(m => m.init()));
  const company = await models.Company.create({ name: 'Browser QA company' });
  const pack = await models.Package.create({ code: 'QA-01', name: 'Browser QA package', companies: [company._id] });
  const passwordHash = await hashPassword('Fixture-only-Password!');
  const users = {};
  for (const role of ['contractor', 'level1', 'level2', 'level3', 'admin']) users[role] = await models.User.create({ name: 'QA ' + role, email: role + '@browser.test', role, passwordHash, company: role === 'contractor' ? company._id : undefined });
  await models.RoutingRule.create({ package: pack._id, category: 'Other', level1: users.level1._id, level2: users.level2._id, level3: users.level3._id });
  backend = await new Promise(resolve => { const s = createApp(models).listen(0, '127.0.0.1', () => resolve(s)); });
  const { createServer } = await import('../node_modules/vite/dist/node/index.js');
  const probe = require('node:net').createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const qaPort = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  vite = await createServer({ root: path.resolve(__dirname, '..'), configFile: path.resolve(__dirname, '../vite.config.js'), server: { host: '127.0.0.1', port: qaPort, strictPort: true, proxy: { '/api': 'http://127.0.0.1:' + backend.address().port } } });
  await vite.listen();
  console.log('BROWSER_QA_URL=http://127.0.0.1:' + vite.httpServer.address().port);
  console.log('Type stop to remove isolated fixtures and close both listeners.');
  timer = setTimeout(stop, 20 * 60 * 1000);
  process.stdin.setEncoding('utf8'); process.stdin.on('data', input => { if (input.trim() === 'stop') void stop(); });
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
})().catch(async () => { console.error('Browser fixture startup failed.'); await stop(); });
