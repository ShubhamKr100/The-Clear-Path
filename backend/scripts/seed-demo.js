require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });

const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const mongoose = require('mongoose');
const { createModels, CATEGORIES } = require('../src/models');
const { hashPassword } = require('../src/security');
const { deadline, initialSla, addDays } = require('../src/services/sla');

const TARGET_DATABASE = 'theclearpath_seed_test';
const CREDENTIALS_FILE = path.join(__dirname, '../.demo-seed-credentials.md');
const BASE_URI = process.env.MONGODB_URI;

function seedUri(value) {
  if (!value) throw new Error('MONGODB_URI is required');
  const parsed = new URL(value);
  if (!parsed.protocol.startsWith('mongodb')) throw new Error('MONGODB_URI must be a MongoDB URI');
  parsed.pathname = `/${TARGET_DATABASE}`;
  parsed.searchParams.delete('authSource');
  return parsed.toString();
}

function assertSafeDatabase(uri) {
  const parsed = new URL(uri);
  const name = parsed.pathname.replace(/^\//, '');
  if (name !== TARGET_DATABASE) throw new Error(`Refusing to seed database ${name || '(none)'}`);
}

function readOrCreatePassword() {
  const fromEnv = process.env.SEED_DEMO_PASSWORD;
  if (fromEnv) return fromEnv;
  if (fs.existsSync(CREDENTIALS_FILE)) {
    const match = fs.readFileSync(CREDENTIALS_FILE, 'utf8').match(/Password: `([^`]+)`/);
    if (match) return match[1];
  }
  const password = `DemoSeed-${randomBytes(12).toString('base64url')}!`;
  return password;
}

const names = {
  companies: ['DEMO-SEED Northline Infra Pvt Ltd', 'DEMO-SEED Meridian Civil Works', 'DEMO-SEED Keystone Roads Ltd'],
  packages: [
    ['DEMO-01', 'Highway Construction Package'], ['DEMO-02', 'Bridge Construction Package'],
    ['DEMO-03', 'Road Maintenance Package'], ['DEMO-04', 'Expressway Development Package'],
    ['DEMO-05', 'Utility Relocation Package'], ['DEMO-06', 'Road Widening Package']
  ],
  contractors: ['Asha Menon', 'Bharat Rao', 'Charu Iyer'],
  level1: ['Nikhil Sharma', 'Priya Nair', 'Rohan Das'],
  level2: ['Meera Kapoor', 'Vivek Joshi'],
  level3: ['Anita Kulkarni']
};

const categories = CATEGORIES;
const statuses = ['Submitted', 'Acknowledged', 'Under Review', 'Awaiting Contractor', 'Resolved', 'Closed', 'Reopened'];
const amounts = [1000000, 2499999, 2500000, 2500001, 3000000, 5000000, 750000, 1250000, 1800000, 4200000];
const subjects = ['Running bill certification delay', 'Bridge bearing inspection pending', 'Drawing approval is awaiting review', 'Access to workfront is obstructed', 'Utility shifting coordination delay', 'Extension request not acknowledged', 'Site coordination concern'];

const upsert = (model, filter, update) => model.findOneAndUpdate(filter, { $set: update }, { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true });
const iso = date => new Date(date);
const actorId = user => user._id;

function grievanceHistory(contractor, officer, status, submittedAt, level, currentDeadline, number) {
  const history = [{ actor: contractor, action: 'submitted', next: 'Submitted', at: submittedAt }];
  if (['Acknowledged', 'Under Review', 'Awaiting Contractor', 'Resolved', 'Closed', 'Reopened'].includes(status)) history.push({ actor: officer, action: 'acknowledged', previous: 'Submitted', next: 'Acknowledged', at: iso(+submittedAt + 86400000) });
  if (['Under Review', 'Awaiting Contractor', 'Resolved', 'Closed', 'Reopened'].includes(status)) history.push({ actor: officer, action: 'reviewed', previous: 'Acknowledged', next: 'Under Review', at: iso(+submittedAt + 2 * 86400000) });
  if (status === 'Awaiting Contractor') history.push({ actor: officer, action: 'awaiting-contractor', previous: 'Under Review', next: status, at: currentDeadline });
  if (['Resolved', 'Closed'].includes(status)) history.push({ actor: officer, action: 'resolved', previous: 'Under Review', next: 'Resolved', at: iso(+submittedAt + 4 * 86400000) });
  if (status === 'Closed') history.push({ actor: contractor, action: 'closed', previous: 'Resolved', next: 'Closed', at: iso(+submittedAt + 6 * 86400000) });
  if (status === 'Reopened') history.push({ actor: contractor, action: 'reopened', previous: 'Resolved', next: 'Reopened', at: iso(+submittedAt + 5 * 86400000) });
  return history.map((entry, index) => ({ ...entry, at: entry.at || submittedAt, actor: index === 0 ? contractor : officer }));
}

async function main() {
  const uri = seedUri(BASE_URI);
  assertSafeDatabase(uri);
  const password = readOrCreatePassword();
  if (password.length < 12) throw new Error('SEED_DEMO_PASSWORD must be at least 12 characters');
  await mongoose.connect(uri);
  if (mongoose.connection.name !== TARGET_DATABASE) throw new Error(`Connected to unexpected database ${mongoose.connection.name}`);
  const models = createModels();
  const now = new Date();

  const companyDocs = [];
  for (const name of names.companies) companyDocs.push(await upsert(models.Company, { name }, { name }));

  const users = {};
  const passwordHash = await hashPassword(password);
  const createUser = async (key, name, role, company, index) => {
    const email = `demo-seed-${key}@theclearpath.invalid`;
    users[key] = await upsert(models.User, { email }, { name, email, passwordHash, role, company: company?._id, active: true, packages: [] });
  };
  await createUser('admin', 'DEMO-SEED Administrator', 'admin', null, 0);
  for (let i = 0; i < names.contractors.length; i++) await createUser(`contractor${i + 1}`, `DEMO-SEED ${names.contractors[i]}`, 'contractor', companyDocs[i], i);
  for (let i = 0; i < names.level1.length; i++) await createUser(`level1_${i + 1}`, `DEMO-SEED ${names.level1[i]}`, 'level1', null, i);
  for (let i = 0; i < names.level2.length; i++) await createUser(`level2_${i + 1}`, `DEMO-SEED ${names.level2[i]}`, 'level2', null, i);
  await createUser('level3_1', `DEMO-SEED ${names.level3[0]}`, 'level3', null, 0);

  const packageDocs = [];
  for (let i = 0; i < names.packages.length; i++) {
    const [code, name] = names.packages[i];
    const company = companyDocs[Math.floor(i / 2)];
    packageDocs.push(await upsert(models.Package, { code }, { code, name, companies: [company._id] }));
  }
  for (let i = 0; i < 3; i++) await models.User.updateOne({ _id: users[`contractor${i + 1}`]._id }, { $set: { packages: packageDocs.slice(i * 2, i * 2 + 2).map(p => p._id) } });

  const officers = { level1: [users.level1_1, users.level1_2, users.level1_3], level2: [users.level2_1, users.level2_2], level3: [users.level3_1] };
  for (let i = 0; i < packageDocs.length; i++) for (const category of categories) {
    await upsert(models.RoutingRule, { package: packageDocs[i]._id, category }, { package: packageDocs[i]._id, category, level1: officers.level1[i % 3]._id, level2: officers.level2[i % 2]._id, level3: officers.level3[0]._id });
  }
  for (const [date, name] of [['2026-01-26', 'Republic Day'], ['2026-08-15', 'Independence Day'], ['2026-10-02', 'Gandhi Jayanti']]) await upsert(models.Holiday, { date }, { date, name });

  const boundary = new Map([[1, 1000000], [2, 2499999], [3, 2500000], [4, 2500001], [5, 3000000], [6, 5000000]]);
  for (let i = 1; i <= 60; i++) {
    const number = `DEMO-SEED-${String(i).padStart(3, '0')}`;
    const packageIndex = (i - 1) % packageDocs.length;
    const companyIndex = Math.floor(packageIndex / 2);
    const contractor = users[`contractor${companyIndex + 1}`];
    const packageDoc = packageDocs[packageIndex];
    const category = categories[(i - 1) % categories.length];
    const status = statuses[(i - 1) % statuses.length];
    const amount = boundary.get(i) || amounts[(i - 1) % amounts.length];
    const level = i % 15 === 0 ? 3 : (amount > 2500000 ? 2 : 1);
    const routing = await models.RoutingRule.findOne({ package: packageDoc._id, category }).lean();
    const assignedOfficer = routing[`level${level}`];
    const submittedAt = iso(now - ((i % 12) + 1) * 14 * 86400000);
    const startingLevel = amount > 2500000 ? 2 : 1;
    const sla = initialSla(submittedAt, ['2026-01-26', '2026-08-15', '2026-10-02'], startingLevel);
    const overdue = i % 9 === 0 || status === 'Reopened';
    const currentDeadline = overdue ? iso(now - 86400000) : (status === 'Awaiting Contractor' ? iso(now + 2 * 86400000) : sla.currentDeadline);
    const resolvedAt = ['Resolved', 'Closed'].includes(status) ? iso(submittedAt.getTime() + 4 * 86400000) : undefined;
    const closedAt = status === 'Closed' ? iso(submittedAt.getTime() + 6 * 86400000) : undefined;
    const pauses = status === 'Awaiting Contractor' ? [{ startedAt: iso(now - 86400000), endedAt: undefined, workingDays: undefined }] : [];
    const event = (action, actor, index, internal = false) => ({ key: `${number}-${action}-${index}`, actor: actor._id, action, at: iso(+submittedAt + index * 86400000), internal, recipients: internal ? [assignedOfficer] : [contractor._id, assignedOfficer], delivered: true });
    const events = [event('submitted', contractor, 0), ...(status !== 'Submitted' ? [event('acknowledged', assignedOfficer ? { _id: assignedOfficer } : contractor, 1)] : [])];
    if (status === 'Awaiting Contractor') events.push(event('paused', assignedOfficer ? { _id: assignedOfficer } : contractor, 3));
    if (status === 'Reopened') events.push(event('reopened', contractor, 5));
    if (level > 1) events.push(event('escalated', assignedOfficer ? { _id: assignedOfficer } : contractor, 4));
    if (resolvedAt) events.push(event('resolved', assignedOfficer ? { _id: assignedOfficer } : contractor, 4));
    if (closedAt) events.push(event('closed', contractor, 6));
    const messages = ['Awaiting Contractor', 'Resolved', 'Closed', 'Reopened'].includes(status) ? [{ actor: contractor._id, text: 'Please find the latest site update for review.', at: iso(+submittedAt + 3 * 86400000) }] : [];
    const internalNotes = i % 2 === 0 ? [{ actor: assignedOfficer, text: 'DEMO-SEED internal review note: documents checked against package records.', at: iso(+submittedAt + 2 * 86400000) }] : [];
    const grievance = {
      number, contractor: contractor._id, company: companyDocs[companyIndex]._id, package: packageDoc._id, category,
      ...(category === 'Other' ? { otherCategory: 'Site coordination and documentation' } : {}), subject: `${subjects[(i - 1) % subjects.length]} — DEMO-SEED ${i}`,
      description: `DEMO-SEED sample grievance ${i}: the contractor requests review of the recorded project concern and a written resolution.`, amount,
      relatedReference: `BILL-DEMO-${String(i).padStart(3, '0')}`, submittedAt, status, level, assignedOfficer, routingSnapshot: routing,
      originalDeadline: sla.originalDeadline, currentDeadline, acknowledgementDeadline: sla.acknowledgementDeadline, closureDeadline: sla.currentDeadline,
      events, internalNotes, routingSnapshot: { level1: routing.level1, level2: routing.level2, level3: routing.level3 },
      slaHistory: [...sla.slaHistory,
        ...(level >= 2 ? [{ action: 'escalated', at: iso(+submittedAt + 4 * 86400000), effectiveAt: sla.currentDeadline, level: 1, nextLevel: 2, nextOfficer: routing.level2, nextDeadline: currentDeadline, reason: 'DEMO-SEED escalation history' }] : []),
        ...(level >= 3 ? [{ action: 'escalated', at: iso(+submittedAt + 8 * 86400000), effectiveAt: currentDeadline, level: 2, nextLevel: 3, nextOfficer: routing.level3, nextDeadline: currentDeadline, reason: 'DEMO-SEED second-level escalation history' }] : [])],
      messages, history: grievanceHistory(contractor._id, { _id: assignedOfficer }, status, submittedAt, level, currentDeadline, number), pauses,
      ...(resolvedAt ? { resolvedAt } : {}), ...(closedAt ? { closedAt, satisfactionRating: { value: 4 + (i % 2), comment: 'DEMO-SEED service rating', submittedAt: closedAt, actor: contractor._id } } : {}), breached: overdue, version: 0
    };
    await upsert(models.Grievance, { number }, grievance);
  }

  const grievances = await models.Grievance.find({ number: /^DEMO-SEED-/ }).select('_id number contractor assignedOfficer status').lean();
  for (const g of grievances) {
    await upsert(models.Attachment, { grievance: g._id, name: 'demo-seed-evidence.pdf' }, { grievance: g._id, uploadedBy: g.contractor, name: 'demo-seed-evidence.pdf', mime: 'application/pdf', size: 1024, data: Buffer.from('DEMO-SEED attachment'), internal: false });
    await upsert(models.Attachment, { grievance: g._id, name: 'demo-seed-internal-note.pdf' }, { grievance: g._id, uploadedBy: g.assignedOfficer, name: 'demo-seed-internal-note.pdf', mime: 'application/pdf', size: 1024, data: Buffer.from('DEMO-SEED private attachment'), internal: true });
    const eventKey = `DEMO-SEED-notification-${g.number}`;
    await upsert(models.NotificationOutbox, { eventKey }, { recipient: g.assignedOfficer, grievance: g._id, channel: 'in-app', message: `Grievance ${g.number}: DEMO-SEED deadline reminder`, eventKey });
  }

  fs.writeFileSync(CREDENTIALS_FILE, `# Isolated demo seed credentials\n\nDatabase: \`${TARGET_DATABASE}\`\nPassword for all accounts: \`${password}\`\n\n| Role | Email |\n|---|---|\n| Admin | demo-seed-admin@theclearpath.invalid |\n| Contractor 1 | demo-seed-contractor1@theclearpath.invalid |\n| Contractor 2 | demo-seed-contractor2@theclearpath.invalid |\n| Contractor 3 | demo-seed-contractor3@theclearpath.invalid |\n| Level 1 | demo-seed-level1_1@theclearpath.invalid |\n| Level 2 | demo-seed-level2_1@theclearpath.invalid |\n| Level 3 | demo-seed-level3_1@theclearpath.invalid |\n`);
  const counts = { users: await models.User.countDocuments({ email: /^demo-seed-/ }), companies: await models.Company.countDocuments({ name: /^DEMO-SEED/ }), packages: await models.Package.countDocuments({ code: /^DEMO-/ }), grievances: await models.Grievance.countDocuments({ number: /^DEMO-SEED-/ }), routingRules: await models.RoutingRule.countDocuments({}), notifications: await models.NotificationOutbox.countDocuments({ eventKey: /^DEMO-SEED-/ }) };
  console.log(JSON.stringify({ database: mongoose.connection.name, ...counts }, null, 2));
}

main().catch(error => { console.error(`Demo seed failed: ${error.message}`); process.exitCode = 1; }).finally(() => mongoose.disconnect());
