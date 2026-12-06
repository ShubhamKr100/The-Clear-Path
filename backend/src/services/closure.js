const { makeEvent } = require('./events');
const { deadline, holidaysFor } = require('./sla');
async function checkClosures(models, now = new Date()) {
  let changed = 0;
  const holidays = await holidaysFor(models);
  const eligible = { status: 'Resolved', resolvedAt: { $type: 'date' }, $or: [{ closureDeadline: { $lt: now } }, { closureDeadline: null }] };
  for await (const g of models.Grievance.find(eligible).cursor()) {
    // Older resolved records can be evaluated without a migration/backfill.
    const due = g.closureDeadline || deadline(g.resolvedAt, 10, holidays);
    if (+due >= +now) continue;
    const event = makeEvent(g, null, 'automatically.closed', { status: g.status, resolvedAt: g.resolvedAt }, { status: 'Closed', closedAt: now, deadline: due }, now);
    const result = await models.Grievance.updateOne({ _id: g._id, version: g.version, ...eligible }, {
      $set: { status: 'Closed', closedAt: now }, $inc: { version: 1 },
      $push: { events: event, slaHistory: { action: 'automatically.closed', at: now, effectiveAt: due, level: g.level, reason: 'No contractor response within 10 working days' } }
    }, { runValidators: true });
    changed += result.modifiedCount;
  }
  return changed;
}
module.exports = { checkClosures };
