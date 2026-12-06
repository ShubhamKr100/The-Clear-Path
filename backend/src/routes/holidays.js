const express = require('express');
const { authenticate, allowRoles, asyncRoute } = require('../security');
const { validDate } = require('../services/sla');
module.exports = models => {
  const router = express.Router();
  router.use(authenticate(models), allowRoles('admin'));
  const input = req => {
    const b = req.body;
    if (!b || Object.keys(b).some(k => !['date', 'name'].includes(k)) || !validDate(b.date) || typeof b.name !== 'string' || !b.name.trim() || b.name.length > 200) throw Object.assign(new Error('Invalid holiday'), { status: 400 });
    return { date: b.date, name: b.name.trim() };
  };
  router.get('/', asyncRoute(async (req, res) => res.json({ holidays: await models.Holiday.find().sort({ date: 1 }) })));
  router.post('/', asyncRoute(async (req, res) => res.status(201).json({ holiday: await models.Holiday.create(input(req)) })));
  router.put('/:id', asyncRoute(async (req, res) => {
    const holiday = await models.Holiday.findByIdAndUpdate(req.params.id, { $set: input(req) }, { new: true, runValidators: true });
    if (!holiday) return res.status(404).json({ message: 'Holiday not found' });
    res.json({ holiday });
  }));
  router.delete('/:id', asyncRoute(async (req, res) => {
    if (!await models.Holiday.findByIdAndDelete(req.params.id)) return res.status(404).json({ message: 'Holiday not found' });
    res.status(204).end();
  }));
  return router;
};
