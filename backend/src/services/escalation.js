const { deadline, holidaysFor } = require('./sla');
const { makeEvent, publishEvents } = require('./events');
const { checkClosures } = require('./closure');
const { sendDeadlineReminders } = require('./reminders');

async function checkEscalations(models, now = new Date()) {
  const holidays = await holidaysFor(models);
  const active = { status: { $nin: ['Resolved', 'Closed', 'Awaiting Contractor'] }, breached: false, pauseStartedAt: null, currentDeadline: { $type: 'date' } };
  let changed = 0;
  // At most two promotions plus one breach; each pass reloads persisted state.
  for (let pass = 0; pass < 3; pass++) {
    const cursor = models.Grievance.find({ ...active, $or: [{ currentDeadline: { $lt: now } }, { level: 1, status: 'Submitted', acknowledgementDeadline: { $lt: now } }] }).cursor();
    for await (const g of cursor) {
      const ackMissed = g.level === 1 && g.status === 'Submitted' && g.acknowledgementDeadline && g.acknowledgementDeadline < now;
      const due = ackMissed && g.acknowledgementDeadline < g.currentDeadline ? g.acknowledgementDeadline : g.currentDeadline;
      const reason = ackMissed && +due === +g.acknowledgementDeadline ? 'Acknowledgement deadline missed' : 'Resolution deadline missed';
      const nextLevel = Math.min(g.level + 1, 3);
      const officer = g.level < 3 ? g.routingSnapshot['level' + nextLevel] : g.assignedOfficer;
      if (!officer) continue; // Never invent routing for incomplete legacy records.
      const nextDeadline = g.level < 3 ? deadline(due, 5, holidays) : g.currentDeadline;
      const action = g.level < 3 ? 'escalated' : 'breached';
      const event = makeEvent({ contractor: g.contractor, assignedOfficer: officer }, null, action, { level: g.level, assignedOfficer: g.assignedOfficer, deadline: g.currentDeadline }, { level: nextLevel, assignedOfficer: officer, deadline: nextDeadline, reason }, now);
      const result = await models.Grievance.updateOne({ _id: g._id, version: g.version, level: g.level, ...active }, {
        $set: { level: nextLevel, assignedOfficer: officer, currentDeadline: nextDeadline, breached: g.level === 3, escalationReason: reason },
        $inc: { version: 1 },
        $push: { events: event, slaHistory: { action, at: now, effectiveAt: due, level: g.level, nextLevel, previousOfficer: g.assignedOfficer, nextOfficer: officer, previousDeadline: g.currentDeadline, nextDeadline, reason } }
      }, { runValidators: true });
      changed += result.modifiedCount;
    }
  }
  return changed;
}
async function checkLifecycle(models, now = new Date()) {
  const escalated = await checkEscalations(models, now);
  const closed = await checkClosures(models, now);
  const reminders = await sendDeadlineReminders(models, now);
  await publishEvents(models);
  return { escalated, closed, reminders };
}
function startEscalationWorker(models, interval = 30000, nowProvider = async () => new Date()) {
  let stopped = false, timer, running;
  async function tick() {
    if (stopped) return;
    running = Promise.resolve(nowProvider()).then(now => checkLifecycle(models, now));
    try { await running; } catch { console.error('SLA escalation check failed; retrying on next tick.'); }
    if (!stopped) { timer = setTimeout(tick, interval); timer.unref(); }
  }
  void tick();
  return async () => { stopped = true; clearTimeout(timer); await running?.catch(() => {}); };
}
module.exports = { checkEscalations, startEscalationWorker, checkLifecycle };
