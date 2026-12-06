const { displayReference } = require('./reference');
const { randomUUID } = require('node:crypto');

function makeEvent(g, actor, action, previous, next, at = new Date(), internal = false) {
  // Public updates go to the submitting contractor and current/new assigned officer.
  // Private events never generate contractor notifications, even without note text.
  const recipients = internal ? [g.assignedOfficer] : [g.contractor, g.assignedOfficer];
  return { key: randomUUID(), actor: actor || null, action, previous, next, at, internal, recipients: [...new Set(recipients.filter(Boolean).map(String))], delivered: false };
}
async function insertOnce(model, eventKey, record) {
  try { await model.updateOne({ eventKey }, { $setOnInsert: { ...record, eventKey } }, { upsert: true, runValidators: true, timestamps: false }); }
  catch (error) { if (error.code !== 11000) throw error; }
}
async function publishEvents(models, grievanceId) {
  // Outbox intent is committed with the business mutation, not in a later write.
  // A restart can replay every unfinished event safely after a partial delivery.
  await Promise.all([models.AuditLog.init(), models.NotificationOutbox.init()]);
  for (const name of ['Grievance', 'Attachment']) {
    const model = models[name];
    const filter = { 'events.delivered': false, ...(grievanceId ? name === 'Grievance' ? { _id: grievanceId } : { grievance: grievanceId } : {}) };
    for await (const record of model.find(filter).select('+events').cursor()) {
      const id = name === 'Grievance' ? record._id : record.grievance;
      const grievance = name === 'Grievance' ? record : await models.Grievance.findById(id).select('number').lean();
      const grievanceNumber = grievance ? displayReference(grievance) : 'unavailable';
      for (const event of record.events.filter(e => !e.delivered)) {
        await insertOnce(models.AuditLog, event.key, { actor: event.actor, action: event.action, entity: 'Grievance', entityId: id, previous: event.previous, next: event.next, at: event.at, internal: event.internal, createdAt: event.at, updatedAt: event.at });
        for (const recipient of event.recipients) for (const channel of ['in-app', 'email']) {
          await insertOnce(models.NotificationOutbox, `${event.key}:${recipient}:${channel}`, { recipient, grievance: id, channel, message: `Grievance ${grievanceNumber}: ${event.action}`, createdAt: event.at, updatedAt: event.at });
        }
        await model.updateOne({ _id: record._id, 'events.key': event.key }, { $set: { 'events.$.delivered': true } }, { timestamps: false });
      }
    }
  }
}
async function deliverBestEffort(models, id) {
  try { await publishEvents(models, id); }
  catch { console.error('Grievance event delivery deferred to background retry.'); }
}
module.exports = { makeEvent, publishEvents, deliverBestEffort };
