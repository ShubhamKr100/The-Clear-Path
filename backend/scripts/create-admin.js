require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });
const mongoose = require('mongoose');
const { connectDatabase } = require('../src/config/database');
const { createModels } = require('../src/models');
const { hashPassword } = require('../src/security');

// Read a JSON object from standard input, not command-line arguments or logs.
async function main() {
  let input = '';
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > 4096) throw new Error('Input too large');
  }
  const { name, email, password } = JSON.parse(input);
  const passwordHash = await hashPassword(password);
  if (!(await connectDatabase()).configured) throw new Error('MongoDB must be configured');
  const models = createModels();
  await models.User.init();
  const user = await models.User.create({ name, email, passwordHash, role: 'admin' });
  await models.AuditLog.create({ actor: user._id, action: 'admin.provisioned', entity: 'User', entityId: user._id, next: { role: 'admin' } });
  console.log('Administrator created.');
}
main().catch(() => { console.error('Administrator creation failed. Check input, password length, duplicate email and MongoDB configuration.'); process.exitCode = 1; }).finally(() => mongoose.disconnect());
