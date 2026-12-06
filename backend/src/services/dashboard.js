const { grievanceFilter } = require('../security');
const { CATEGORIES } = require('../models');
const { DAY, pausedDuration, holidaysFor } = require('./sla');
const { summarizeGrievances } = require('./reporting');

async function dashboard(models, user, now = new Date()) {
  const holidays = await holidaysFor(models);
  const totals = { total: 0, open: 0, resolved: 0, closed: 0, reopened: 0, escalated: 0, breached: 0 };
  const openByCategory = Object.fromEntries(CATEGORIES.map(category => [category, 0]));
  const openByLevel = { 1: 0, 2: 0, 3: 0 };
  const ageing = { '0-7': 0, '8-15': 0, '16-30': 0, '>30': 0 };
  const slaMonitoring = { upcoming: 0, overdue: 0, paused: 0 };
  const officers = new Map();
  let resolutionDays = 0, resolutionCount = 0;
  const elapsed = (start, end) => pausedDuration(start, end, holidays) / DAY;
  const cursor = models.Grievance.find(grievanceFilter(user)).select(
    'status category level submittedAt resolvedAt assignedOfficer routingSnapshot slaHistory breached package amount currentDeadline pauseStartedAt'
  ).lean().cursor();
  const analyticsRows = [];
  const packageIds = new Set();
  for await (const g of cursor) {
    analyticsRows.push(g);
    if (g.package) packageIds.add(String(g.package));
    totals.total++;
    const open = !['Resolved', 'Closed'].includes(g.status);
    if (open) {
      totals.open++;
      openByCategory[g.category]++;
      openByLevel[g.level]++;
      const days = elapsed(g.submittedAt, new Date(Math.max(+g.submittedAt, +now)));
      ageing[days <= 7 ? '0-7' : days <= 15 ? '8-15' : days <= 30 ? '16-30' : '>30']++;
      if (g.pauseStartedAt) slaMonitoring.paused++;
      else if (g.breached || (g.currentDeadline && +g.currentDeadline <= +now)) slaMonitoring.overdue++;
      else if (g.currentDeadline) slaMonitoring.upcoming++;
    } else {
      totals[g.status === 'Resolved' ? 'resolved' : 'closed']++;
      if (g.resolvedAt && +g.resolvedAt >= +g.submittedAt && +g.resolvedAt <= +now) {
        resolutionDays += elapsed(g.submittedAt, g.resolvedAt);
        resolutionCount++;
      }
    }
    if (g.status === 'Reopened') totals.reopened++;
    const history = g.slaHistory || [];
    if (g.level > 1 || history.some(h => h.action === 'escalated')) totals.escalated++;
    if (g.breached) totals.breached++;
    const handled = new Set(), missed = new Set();
    const add = (set, officer) => { if (officer) set.add(String(officer)); };
    add(handled, g.assignedOfficer);
    // Snapshot officers at future levels have not handled this case yet.
    for (let level = 1; level <= g.level; level++) add(handled, g.routingSnapshot?.['level' + level]);
    for (const h of history) {
      add(handled, h.previousOfficer);
      add(handled, h.nextOfficer);
      if (['escalated', 'breached'].includes(h.action)) add(missed, h.previousOfficer);
    }
    for (const officer of handled) {
      if (!officers.has(officer)) officers.set(officer, { officer, handled: 0, breached: 0 });
      const row = officers.get(officer);
      row.handled++;
      if (missed.has(officer)) row.breached++;
    }
  }
  const analyticsOfficerIds = new Set([...officers.keys(), ...analyticsRows.map(row => row.assignedOfficer).filter(Boolean).map(String)]);
  const officerNames = await models.User.find({ _id: { $in: [...analyticsOfficerIds] } }).select('name').lean();
  const packageNames = await models.Package.find({ _id: { $in: [...packageIds] } }).select('code name').lean();
  const names = new Map(officerNames.map(officer => [String(officer._id), officer.name]));
  const packageLabels = new Map(packageNames.map(packageItem => [String(packageItem._id), `${packageItem.code} — ${packageItem.name}`]));
  const analytics = summarizeGrievances(analyticsRows, { packageNames: packageLabels, officerNames: names, holidays, now });
  return {
    asOf: now.toISOString(), totals, openByCategory, openByLevel, ageing, slaMonitoring,
    breachRateByOfficer: [...officers.values()].sort((a, b) => a.officer.localeCompare(b.officer))
      .map(row => ({ ...row, officerName: names.get(row.officer) || 'Officer unavailable', breachRate: row.breached / row.handled })),
    averageResolutionWorkingDays: resolutionCount ? resolutionDays / resolutionCount : null,
    resolutionCount,
    monthlyTrends: analytics.monthlyTrends,
    resolutionSuccessRate: analytics.resolutionSuccessRate,
    packageCounts: analytics.packageCounts.map(row => ({ ...row, label: packageLabels.get(row.package) || row.name })),
    totalDisputedAmount: analytics.totalDisputedAmount,
    officerPerformance: analytics.officerPerformance
  };
}

module.exports = { dashboard };
