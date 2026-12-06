const { displayReference } = require('./reference');
const { DAY, pausedDuration } = require('./sla');

const IST = 'Asia/Kolkata';

function monthKey(value) {
  if (!value) return null;
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit' }).formatToParts(new Date(value));
  const year = parts.find(part => part.type === 'year')?.value;
  const month = parts.find(part => part.type === 'month')?.value;
  return year && month ? `${year}-${month}` : null;
}

function safeName(names, id, fallback) {
  return names?.get(String(id)) || fallback;
}

function summarizeGrievances(rows, { packageNames = new Map(), officerNames = new Map(), holidays = [], now = new Date() } = {}) {
  const totals = { total: 0, resolved: 0, closed: 0 };
  const monthly = new Map();
  const packages = new Map();
  const officers = new Map();
  let totalDisputedAmount = 0;
  const resolutionDays = [];
  const workingDays = (start, end) => pausedDuration(new Date(start), new Date(end), holidays) / DAY;

  for (const row of rows) {
    totals.total++;
    const isResolved = ['Resolved', 'Closed'].includes(row.status);
    if (row.status === 'Resolved') totals.resolved++;
    if (row.status === 'Closed') totals.closed++;
    const submittedMonth = monthKey(row.submittedAt);
    if (submittedMonth) monthly.set(submittedMonth, { month: submittedMonth, submissions: 0, resolutions: 0 });
    if (submittedMonth) monthly.get(submittedMonth).submissions++;
    const resolvedMonth = isResolved && row.resolvedAt ? monthKey(row.resolvedAt) : null;
    if (resolvedMonth) {
      if (!monthly.has(resolvedMonth)) monthly.set(resolvedMonth, { month: resolvedMonth, submissions: 0, resolutions: 0 });
      monthly.get(resolvedMonth).resolutions++;
    }
    if (Number.isFinite(row.amount) && row.amount >= 0) totalDisputedAmount += row.amount;
    const packageKey = String(row.package || '');
    if (packageKey) {
      const item = packages.get(packageKey) || { package: packageKey, code: safeName(packageNames, packageKey, 'Package unavailable'), name: safeName(packageNames, packageKey, 'Package unavailable'), count: 0 };
      item.count++;
      packages.set(packageKey, item);
    }
    const officerKey = row.assignedOfficer ? String(row.assignedOfficer) : '';
    if (officerKey) {
      const item = officers.get(officerKey) || { officer: officerKey, name: safeName(officerNames, officerKey, 'Officer unavailable'), assigned: 0, resolved: 0, slaCompliant: 0, resolutionDays: [] };
      item.assigned++;
      if (!row.breached) item.slaCompliant++;
      if (isResolved && row.resolvedAt) {
        item.resolved++;
        const days = workingDays(row.submittedAt, row.resolvedAt);
        if (Number.isFinite(days)) { item.resolutionDays.push(days); resolutionDays.push(days); }
      }
      officers.set(officerKey, item);
    }
  }
  const officerPerformance = [...officers.values()].map(item => ({
    officer: item.officer,
    name: item.name,
    assigned: item.assigned,
    resolved: item.resolved,
    slaComplianceRate: item.assigned ? item.slaCompliant / item.assigned : null,
    averageResolutionWorkingDays: item.resolutionDays.length ? item.resolutionDays.reduce((sum, value) => sum + value, 0) / item.resolutionDays.length : null
  }));
  const successful = totals.resolved + totals.closed;
  return {
    monthlyTrends: [...monthly.values()].sort((a, b) => a.month.localeCompare(b.month)),
    resolutionSuccessRate: { successful, total: totals.total, percentage: totals.total ? successful / totals.total * 100 : null },
    packageCounts: [...packages.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    totalDisputedAmount,
    officerPerformance,
    resolutionDays
  };
}

function safeReportRow(grievance, names = {}) {
  return {
    'Grievance Reference': displayReference(grievance),
    Company: grievance.company?.name || 'Company unavailable',
    'Package code': grievance.package?.code || 'Package unavailable',
    'Package name': grievance.package?.name || 'Package unavailable',
    Category: grievance.category === 'Other' && grievance.otherCategory ? `Other: ${grievance.otherCategory}` : grievance.category,
    Subject: grievance.subject,
    'Amount (INR)': Number.isFinite(grievance.amount) ? grievance.amount : null,
    Status: grievance.status,
    Level: grievance.level,
    'Assigned officer': grievance.assignedOfficer?.name || safeName(names.officers, grievance.assignedOfficer, 'Officer unavailable'),
    Submitted: grievance.submittedAt || null,
    Resolved: grievance.resolvedAt || null,
    'Original deadline': grievance.originalDeadline || null,
    'Current deadline': grievance.currentDeadline || null,
    'SLA breached': Boolean(grievance.breached)
  };
}

module.exports = { monthKey, summarizeGrievances, safeReportRow };
