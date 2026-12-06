const express = require('express');
const { authenticate, allowRoles, asyncRoute } = require('../security');
const { readClock, setClock, resetClock, production } = require('../services/clock');

module.exports = models => {
  const router = express.Router();
  if (production()) return router;
  router.use(authenticate(models), allowRoles('admin'));
  router.get('/admin/test-clock', asyncRoute(async (req, res) => res.json({ clock: await readClock(models) })));
  router.put('/admin/test-clock', asyncRoute(async (req, res) => {
    if (!req.body || Object.keys(req.body).some(key => key !== 'now')) return res.status(400).json({ message: 'Only now is accepted' });
    res.json({ clock: await setClock(models, req.body.now, req.user._id) });
  }));
  router.delete('/admin/test-clock', asyncRoute(async (req, res) => res.json({ clock: await resetClock(models, req.user._id) })));
  return router;
};
