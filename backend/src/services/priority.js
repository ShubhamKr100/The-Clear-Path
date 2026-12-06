// Display-only priority. It never changes routing, escalation, or SLA values.
// CRITICAL: overdue, <=0.5 working days remaining, or amount >= INR 25 lakh.
// HIGH: <=2 working days remaining, amount >= INR 10 lakh, or site/utility hindrance.
// MEDIUM: <=5 working days remaining, amount >= INR 2.5 lakh, or delay category.
// LOW: all other active and completed grievances.
const DELAY_CATEGORIES = new Set(['Payment delay', 'RFI or inspection delay', 'Drawing approval delay']);
function priority({ amount, category, slaOverdue = false, slaRemainingWorkingDays, status }) {
  if (slaOverdue || (slaRemainingWorkingDays != null && slaRemainingWorkingDays <= 0.5) || Number(amount) >= 2500000) return 'CRITICAL';
  if ((slaRemainingWorkingDays != null && slaRemainingWorkingDays <= 2) || Number(amount) >= 1000000 || ['Land or site hindrance', 'Utility shifting'].includes(category)) return 'HIGH';
  if ((slaRemainingWorkingDays != null && slaRemainingWorkingDays <= 5) || Number(amount) >= 250000 || DELAY_CATEGORIES.has(category)) return 'MEDIUM';
  return 'LOW';
}
module.exports = { priority };
