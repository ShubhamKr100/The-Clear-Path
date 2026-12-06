const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

test('Step 25 duplicate blocking is disabled by default only outside production/test and can be re-enabled', () => {
  const script = "const r=require('./src/routes/grievances'); process.stdout.write(String(r.duplicateBlockingEnabled()))";
  const run = env => execFileSync(process.execPath, ['-e', script], { cwd: require('node:path').join(__dirname, '..'), env: { ...process.env, ...env } }).toString();
  assert.equal(run({ NODE_ENV: 'development', ENABLE_DUPLICATE_GRIEVANCE_BLOCKING: '' }), 'false');
  assert.equal(run({ NODE_ENV: 'development', ENABLE_DUPLICATE_GRIEVANCE_BLOCKING: 'true' }), 'true');
  assert.equal(run({ NODE_ENV: 'production', ENABLE_DUPLICATE_GRIEVANCE_BLOCKING: 'false' }), 'false');
});
