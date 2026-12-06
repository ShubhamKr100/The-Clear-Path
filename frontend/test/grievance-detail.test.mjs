import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

test('grievance audit renders populated actors and system events without exposing IDs', async () => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  try {
    const { AuditHistory } = await vite.ssrLoadModule('/src/pages.jsx');
    const officerId = 'abcdef123456789012345678';
    const state = { data: { history: [
      { _id: 'audit-1', action: 'submitted', actor: { _id: officerId, name: 'Assigned Officer' }, actorName: 'Assigned Officer' },
      { _id: 'audit-2', action: 'escalated', actor: null },
    ] } };
    const html = renderToStaticMarkup(React.createElement(AuditHistory, { state, page: 1 }));

    assert.match(html, /Assigned Officer/);
    assert.match(html, /System/);
    assert.ok(!html.includes(officerId));
  } finally {
    await vite.close();
  }
});
