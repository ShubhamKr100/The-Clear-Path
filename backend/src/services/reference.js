// Preserve the entire 96-bit identity; legacy aliases need no migration or counter.
const legacyNumber = /^TCP-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function displayReference({ number, _id }) {
  if (!legacyNumber.test(number)) return number;
  return 'TCP-L-' + Buffer.from(String(_id), 'hex').toString('base64url');
}

function legacyId(reference) {
  if (!/^TCP-L-[A-Za-z0-9_-]{16}$/.test(reference)) return null;
  return Buffer.from(reference.slice(6), 'base64url').toString('hex');
}

function notificationDisplay(row) {
  if (!row.grievance) return row;
  const message = row.message.replace(/^(Grievance )(TCP-[a-f0-9-]+)(?=[: ])/i,
    (_, label, number) => label + displayReference({ number, _id: row.grievance }));
  return { ...row, message };
}

module.exports = { displayReference, legacyId, legacyNumber, notificationDisplay };
