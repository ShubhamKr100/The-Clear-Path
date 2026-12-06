const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');

test('health endpoint is registered', () => {
  const healthRoute = app._router.stack.some(
    (layer) => layer.route && layer.route.path === '/api/health'
  );

  assert.equal(healthRoute, true);
});
