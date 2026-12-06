const { notificationDisplay } = require('../services/reference');
const express = require('express');
const { authenticate, allowRoles, grievanceFilter, asyncRoute } = require('../security');
const { makeEvent, deliverBestEffort } = require('../services/events');
const { currentTime } = require('../services/clock');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const id = value => { if (!/^[a-f0-9]{24}$/i.test(value || '')) fail(400, 'Invalid ID'); return value; };
const eventDescription = entry => ({
  submitted: 'Grievance submitted', 'status.changed': entry.next?.status === 'Acknowledged' ? 'Grievance acknowledged' : entry.next?.status === 'Under Review' && entry.previous?.status === 'Awaiting Contractor' ? 'SLA resumed — review continued' : entry.next?.status === 'Under Review' ? 'Review started' : entry.next?.status === 'Awaiting Contractor' ? 'SLA paused — contractor information requested' : entry.next?.status === 'Resolved' ? 'Grievance resolved' : entry.next?.status === 'Closed' ? 'Grievance closed' : entry.next?.status === 'Reopened' ? 'Grievance reopened' : 'Status updated',
  replied: 'Response added', escalated: 'Grievance escalated', breached: 'SLA breached', 'automatically.closed': 'Grievance automatically closed', 'internal.note.added': 'Internal note added'
}[entry.action] || entry.action.replaceAll('.', ' '));
module.exports = models => {
  const router = express.Router();
  router.use(authenticate(models));
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  const page = req => { const n = Number(req.query.page || 1); if (!Number.isSafeInteger(n) || n < 1 || n > 100000) fail(400, 'Invalid page'); return n; };
  async function grievance(req) {
    const g = await models.Grievance.findOne({ _id: id(req.params.id), ...grievanceFilter(req.user) });
    if (!g) fail(404, 'Grievance not found');
    return g;
  }
  router.get('/notifications', asyncRoute(async (req, res) => {
    const n = page(req);
    const rows = await models.NotificationOutbox.find({ recipient: req.user._id, channel: 'in-app' }).select('grievance message readAt createdAt').sort({ createdAt: -1, _id: -1 }).skip((n - 1) * 50).limit(50).lean();
    res.json({ notifications: rows.map(notificationDisplay), page: n });
  }));
  router.patch('/notifications/:id/read', asyncRoute(async (req, res) => {
    const filter = { _id: id(req.params.id), recipient: req.user._id, channel: 'in-app' };
    await models.NotificationOutbox.updateOne({ ...filter, readAt: null }, { $set: { readAt: new Date() } });
    const notification = await models.NotificationOutbox.findOne(filter).select('grievance message readAt createdAt');
    if (!notification) fail(404, 'Notification not found');
    res.json({ notification: notificationDisplay(notification.toObject()) });
  }));
  router.get('/grievances/:id/audit', asyncRoute(async (req, res) => {
    const g = await grievance(req), n = page(req);
    const history = await models.AuditLog.find({ entity: 'Grievance', entityId: g._id, ...(req.user.role === 'contractor' ? { internal: false } : {}) }).select('actor action previous next at').populate('actor', 'name').sort({ at: 1, _id: 1 }).skip((n - 1) * 50).limit(50);
    res.json({ history: history.map(entry => ({ ...entry.toObject(), actorName: entry.actor?.name || 'System', description: eventDescription(entry) })), page: n });
  }));
  router.get('/grievances/:id/notes', allowRoles('level1', 'level2', 'level3'), asyncRoute(async (req, res) => {
    const g = await grievance(req);
    const record = await models.Grievance.findOne({ _id: g._id, ...grievanceFilter(req.user) }).select('+internalNotes');
    if (!record) fail(404, 'Grievance not found');
    res.json({ notes: await models.Grievance.findById(g._id).select('+internalNotes').populate('internalNotes.actor', 'name').then(value => value.internalNotes) });
  }));
  router.post('/grievances/:id/notes', allowRoles('level1', 'level2', 'level3'), asyncRoute(async (req, res) => {
    const b = req.body;
    if (!b || Object.keys(b).some(k => k !== 'text') || typeof b.text !== 'string' || !b.text.trim() || b.text.length > 10000) fail(400, 'Note text required (maximum 10000 characters)');
    const g = await grievance(req), now = await currentTime(models);
    const note = { actor: req.user._id, text: b.text.trim(), at: now };
    const event = makeEvent(g, req.user._id, 'internal.note.added', null, note, now, true);
    const result = await models.Grievance.updateOne({ _id: g._id, version: g.version, ...grievanceFilter(req.user) }, { $push: { internalNotes: note, events: event }, $inc: { version: 1 } });
    if (!result.modifiedCount) fail(409, 'Grievance changed; reload and retry');
    await deliverBestEffort(models, g._id);
    res.status(201).json({ note });
  }));
  return router;
};
