const express = require('express');
const { authenticate, asyncRoute } = require('../security');
const { dashboard } = require('../services/dashboard');
const { currentTime } = require('../services/clock');

module.exports = models => {
  const router = express.Router();
  router.get('/dashboard', authenticate(models), asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await dashboard(models, req.user, await currentTime(models)));
  }));
  return router;
};
