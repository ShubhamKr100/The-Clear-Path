const { displayReference } = require('./reference');
const { holidaysFor, pausedDuration, DAY } = require('./sla');

async function sendDeadlineReminders(models, now = new Date()) {
  const holidays = await holidaysFor(models);
  let created = 0;
  const active = { status: { $nin: ['Resolved', 'Closed'] }, pauseStartedAt: null, currentDeadline: { $type: 'date' }, assignedOfficer: { $type: 'objectId' } };
  for await (const grievance of models.Grievance.find(active).select('number assignedOfficer currentDeadline').cursor()) {
    if (+grievance.currentDeadline <= +now) continue;
    const remaining = pausedDuration(now, grievance.currentDeadline, holidays) / DAY;
    if (!(remaining > 0 && remaining <= 2)) continue;
    const days = remaining <= 1 ? 1 : 2;
    const eventKey = `sla-reminder:${grievance._id}:${new Date(grievance.currentDeadline).getTime()}:${days}`;
    const result = await models.NotificationOutbox.updateOne(
      { eventKey },
      { $setOnInsert: { eventKey, recipient: grievance.assignedOfficer, grievance: grievance._id, channel: 'in-app', message: `Grievance ${displayReference(grievance)} has ${days} working day${days === 1 ? '' : 's'} remaining before its SLA deadline.`, createdAt: now, updatedAt: now } },
      { upsert: true, timestamps: false }
    );
    if (result.upsertedCount) created++;
  }
  return created;
}

module.exports = { sendDeadlineReminders };
