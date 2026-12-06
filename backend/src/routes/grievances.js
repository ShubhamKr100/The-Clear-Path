const { displayReference, legacyId, legacyNumber } = require('../services/reference');
const express = require('express');
const { CATEGORIES } = require('../models');
const { initialSla, holidaysFor, pausedDuration, extend, DAY, deadline } = require('../services/sla');
const { makeEvent, deliverBestEffort } = require('../services/events');
const { currentTime } = require('../services/clock');
const { priority } = require('../services/priority');
const { authenticate, allowRoles, asyncRoute, grievanceFilter } = require('../security');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const id = value => { if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value)) fail(400, 'Invalid identifier'); return value; };
const text = (value, max = 10000) => { if (typeof value !== 'string' || !value.trim() || value.length > max) fail(400, 'Invalid text'); return value.trim(); };
function body(req, keys) {
  const value = req.body;
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) fail(400, 'Unexpected request fields');
  return value;
}
function similarity(a, b) {
  const words = s => new Set(s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
  const x = words(a), y = words(b);
  return x.size && y.size ? [...x].filter(word => y.has(word)).length / new Set([...x, ...y]).size : 0;
}
// Explicit projection prevents future private fields from leaking through these APIs.
const fields = 'number contractor company package category otherCategory subject description amount relatedReference submittedAt status level assignedOfficer originalDeadline currentDeadline acknowledgementDeadline pauseStartedAt pauses slaHistory breached escalationReason resolvedAt closedAt closureDeadline satisfactionRating linkedGrievance messages history version';
const statuses = ['Submitted', 'Acknowledged', 'Under Review', 'Awaiting Contractor', 'Resolved', 'Closed', 'Reopened'];
const sortFields = { submitted: 'submittedAt', deadline: 'currentDeadline', status: 'status', subject: 'subject' };
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const duplicateBlockingEnabled = () => process.env.ENABLE_DUPLICATE_GRIEVANCE_BLOCKING !== undefined
  ? process.env.ENABLE_DUPLICATE_GRIEVANCE_BLOCKING === 'true'
  : ['production', 'test'].includes(process.env.NODE_ENV);
async function nextGrievanceNumber(models, now) {
  const year = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date(now));
  const prefix = `TCP-${year}-`;
  const existing = await models.Grievance.findOne({ number: new RegExp(`^${prefix}\\d+$`) }).collation({ locale: 'en', numericOrdering: true }).sort({ number: -1 }).select('number').lean();
  const existingValue = existing ? Number(String(existing.number).slice(prefix.length)) : 0;
  const key = `grievance:${year}`;
  try { await models.GrievanceCounter.findOneAndUpdate({ key }, { $setOnInsert: { key, value: existingValue } }, { upsert: true, new: true, setDefaultsOnInsert: true }); }
  catch (error) { if (error.code !== 11000) throw error; }
  await models.GrievanceCounter.findOneAndUpdate({ key }, { $max: { value: existingValue } }, { new: true, runValidators: true });
  const counter = await models.GrievanceCounter.findOneAndUpdate({ key }, { $inc: { value: 1 } }, { new: true, runValidators: true });
  return `${prefix}${String(counter.value).padStart(4, '0')}`;
}
function withSlaRemaining(value, now, holidays) {
  const grievance = value.toObject ? value.toObject() : value;
  const deadlineAt = grievance.currentDeadline && new Date(grievance.currentDeadline);
  if (!deadlineAt || Number.isNaN(+deadlineAt)) return { ...grievance, slaRemainingWorkingDays: null, slaRemainingWorkingMs: null, slaOverdue: false, priority: priority(grievance) };
  const paused = Boolean(grievance.pauseStartedAt);
  const reference = paused ? new Date(grievance.pauseStartedAt) : now;
  const overdue = !paused && +now >= +deadlineAt;
  const remaining = overdue || +reference >= +deadlineAt ? 0 : pausedDuration(reference, deadlineAt, holidays);
  return { ...grievance, slaRemainingWorkingDays: Number((remaining / DAY).toFixed(6)), slaRemainingWorkingMs: remaining, slaOverdue: overdue, priority: priority({ ...grievance, slaRemainingWorkingDays: Number((remaining / DAY).toFixed(6)), slaOverdue: overdue }) };
}
const pdfEscape = value => String(value ?? '').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
function acknowledgementPdf(lines) {
  const stream = ['BT', '/F1 12 Tf', '50 760 Td', '16 TL', ...lines.map(line => `(${pdfEscape(line)}) Tj T*`), 'ET'].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`
  ];
  let output = '%PDF-1.4\n', offsets = [0];
  for (let i = 0; i < objects.length; i++) { offsets.push(Buffer.byteLength(output)); output += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`; }
  const xref = Buffer.byteLength(output);
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => String(offset).padStart(10, '0') + ' 00000 n ').join('\n')}\ntrailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(output, 'utf8');
}
const csvCell = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
module.exports = function grievanceRoutes(models) {
  const router = express.Router();
  router.use(authenticate(models));
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  const officer = allowRoles('level1', 'level2', 'level3');
  async function accessible(req) {
    const g = await models.Grievance.findOne({ _id: id(req.params.id), ...grievanceFilter(req.user) }).select(fields);
    if (!g) fail(404, 'Grievance not found');
    return g;
  }
  async function packageFor(user, packageId) {
    if (typeof packageId !== 'string' || !/^[a-f\d]{24}$/i.test(packageId)) fail(400, 'Select a registered project package assigned to your company');
    const scope = user.role === 'contractor' ? { $or: [{ companies: user.company }, { _id: { $in: user.packages || [] } }] } : {};
    const p = await models.Package.findOne({ _id: id(packageId), ...scope });
    if (!p) fail(403, 'Package not authorized');
    return p;
  }
  async function displayGrievance(value) {
    const g = value.toObject ? value.toObject() : { ...value };
    const [company, projectPackage, contractor, officerUsers] = await Promise.all([
      models.Company.findById(g.company).select('name').lean(),
      models.Package.findById(g.package).select('code name').lean(),
      models.User.findById(g.contractor).select('name').lean(),
      models.User.find({ _id: { $in: [...new Set([g.assignedOfficer, ...(g.messages || []).map(m => m.actor), ...(g.history || []).map(h => h.actor)].filter(Boolean))] } }).select('name').lean()
    ]);
    const names = new Map(officerUsers.map(user => [String(user._id), user.name]));
    const companyName = company?.name || 'Company unavailable', packageLabel = projectPackage ? `${projectPackage.code} — ${projectPackage.name}` : 'Package unavailable', assignedOfficerName = names.get(String(g.assignedOfficer)) || 'Officer unavailable';
    return { ...g, displayReference: displayReference(g), categoryDisplay: g.category === 'Other' && g.otherCategory ? `Other — ${g.otherCategory}` : g.category, companyName, packageCode: projectPackage?.code || 'Package unavailable', packageName: projectPackage?.name || 'Package unavailable', contractorName: contractor?.name || 'Contractor unavailable', assignedOfficerName, messages: (g.messages || []).map(message => ({ ...message, actorName: names.get(String(message.actor)) || 'User unavailable' })), history: (g.history || []).map(entry => ({ ...entry, actorName: names.get(String(entry.actor)) || 'User unavailable' })) };
  }
  async function duplicateList(user, input) {
    await packageFor(user, input.package);
    if (!CATEGORIES.includes(input.category)) fail(400, 'Invalid category');
    const subject = text(input.subject, 240);
    const now = await currentTime(models);
    const candidates = await models.Grievance.find({ contractor: user._id, company: user.company, package: input.package, category: input.category, submittedAt: { $gte: new Date(now - 30 * 86400000), $lte: now } }).select('number subject status submittedAt');
    return candidates.filter(g => similarity(subject, g.subject) >= 0.6);
  }
  router.get('/grievance-options', asyncRoute(async (req, res) => {
    const [company, packages] = await Promise.all([
      req.user.company ? models.Company.findById(req.user.company).select('name').lean() : null,
      models.Package.find(req.user.role === 'contractor' ? { $or: [{ companies: req.user.company }, { _id: { $in: req.user.packages || [] } }] } : {}).select('code name').lean()
    ]);
    res.json({ categories: CATEGORIES, company: req.user.company || null, companyName: company?.name || null, packages, duplicateBlockingEnabled: duplicateBlockingEnabled() });
  }));
  router.get('/admin/routing-rules', allowRoles('admin'), asyncRoute(async (req, res) => res.json({ rules: await models.RoutingRule.find().limit(500) })));
  router.put('/admin/routing-rules', allowRoles('admin'), asyncRoute(async (req, res) => {
    const b = body(req, ['package', 'category', 'level1', 'level2', 'level3']);
    await packageFor(req.user, b.package);
    if (!CATEGORIES.includes(b.category)) fail(400, 'Invalid category');
    for (const role of ['level1', 'level2', 'level3']) if (!await models.User.exists({ _id: id(b[role]), role, active: true })) fail(400, 'Officer role mismatch');
    const rule = await models.RoutingRule.findOneAndUpdate({ package: b.package, category: b.category }, { $set: b }, { upsert: true, new: true, runValidators: true });
    res.json({ rule });
  }));
  router.post('/grievances/duplicates', allowRoles('contractor'), asyncRoute(async (req, res) => res.json({ duplicates: duplicateBlockingEnabled() ? await duplicateList(req.user, body(req, ['package', 'category', 'subject'])) : [] })));
  router.post('/grievances', allowRoles('contractor'), asyncRoute(async (req, res) => {
    const b = body(req, ['subject', 'title', 'description', 'package', 'company', 'category', 'otherCategory', 'amount', 'relatedReference', 'linkedGrievance']);
    if (b.subject && b.title) fail(400, 'Use subject or title, not both');
    const subject = text(b.subject || b.title, 240), description = text(b.description);
    const otherCategory = b.category === 'Other' ? text(b.otherCategory, 240) : undefined;
    if (b.company && id(b.company) !== String(req.user.company)) fail(403, 'Company not authorized');
    const checkDuplicates = duplicateBlockingEnabled() || b.linkedGrievance;
    if (!checkDuplicates) {
      await packageFor(req.user, b.package);
      if (!CATEGORIES.includes(b.category)) fail(400, 'Invalid category');
    }
    const duplicates = checkDuplicates ? await duplicateList(req.user, { ...b, subject }) : [];
    if (b.linkedGrievance && !duplicates.some(g => String(g._id) === id(b.linkedGrievance))) fail(400, 'Link must identify a possible duplicate');
    if (b.amount !== undefined && (typeof b.amount !== 'number' || !Number.isFinite(b.amount) || b.amount < 0)) fail(400, 'Invalid amount');
    const routing = await models.RoutingRule.findOne({ package: b.package, category: b.category });
    if (!routing) fail(409, 'This project package is not yet configured for this grievance category. Please contact your administrator.');
    const routingSnapshot = {};
    for (const role of ['level1', 'level2', 'level3']) {
      if (!await models.User.exists({ _id: routing[role], role, active: true })) fail(409, 'Routing officer unavailable');
      routingSnapshot[role] = routing[role];
    }
    const now = await currentTime(models);
    const startingLevel = b.amount !== undefined && b.amount > 2500000 ? 2 : 1;
    const assignedOfficer = routing['level' + startingLevel];
    const sla = initialSla(now, await holidaysFor(models), startingLevel);
    const values = { ...sla, number: await nextGrievanceNumber(models, now), contractor: req.user._id, company: req.user.company, package: b.package, category: b.category, otherCategory, subject, description, amount: b.amount, relatedReference: b.relatedReference === undefined ? undefined : text(b.relatedReference, 240), linkedGrievance: b.linkedGrievance, submittedAt: now, level: startingLevel, assignedOfficer, routingSnapshot, history: [{ actor: req.user._id, action: 'submitted', next: 'Submitted', at: now }] };
    const g = await models.Grievance.create({ ...values, events: [makeEvent(values, req.user._id, 'submitted', null, { status: 'Submitted', subject, description, package: b.package, company: req.user.company, category: b.category, amount: b.amount, relatedReference: b.relatedReference, linkedGrievance: b.linkedGrievance, level: startingLevel, assignedOfficer, currentDeadline: sla.currentDeadline }, now)] });
    await deliverBestEffort(models, g._id);
    res.status(201).json({ grievance: await displayGrievance(await models.Grievance.findById(g._id).select(fields)), duplicates });
  }));
  router.get('/grievances', asyncRoute(async (req, res) => {
    const page = Number(req.query.page || 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) fail(400, 'Invalid page');
    const query = grievanceFilter(req.user);
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 120) : '';
    if (search) {
      const pattern = new RegExp(escapeRegex(search), 'i');
      query.$or = [{ subject: pattern }, { number: pattern }, { relatedReference: pattern }];
      const aliasId = legacyId(search);
      if (aliasId) query.$or.push({ _id: aliasId, number: legacyNumber });
    }
    if (req.query.status) {
      if (!statuses.includes(req.query.status)) fail(400, 'Invalid status filter');
      query.status = req.query.status;
    }
    if (req.query.level) {
      const level = Number(req.query.level);
      if (![1, 2, 3].includes(level)) fail(400, 'Invalid level filter');
      query.level = level;
    }
    const sortKey = sortFields[req.query.sort] ? req.query.sort : 'submitted';
    const sortDirection = sortKey === 'deadline' || sortKey === 'status' || sortKey === 'subject' ? 1 : -1;
    const sort = { [sortFields[sortKey]]: sortDirection, _id: -1 };
    const [rows, total, holidays, now] = await Promise.all([
      models.Grievance.find(query).select(fields).sort(sort).skip((page - 1) * 50).limit(50).lean(),
      models.Grievance.countDocuments(query),
      holidaysFor(models),
      currentTime(models)
    ]);
    const totalPages = Math.max(1, Math.ceil(total / 50));
    res.json({ grievances: await Promise.all(rows.map(g => displayGrievance(withSlaRemaining(g, now, holidays)))), page, total, totalPages, sort: sortKey });
  }));
  router.get('/grievances/export.csv', asyncRoute(async (req, res) => {
    const [rows, holidays, now] = await Promise.all([
      models.Grievance.find(grievanceFilter(req.user)).select(fields).sort({ submittedAt: -1, _id: -1 }).lean(),
      holidaysFor(models),
      currentTime(models)
    ]);
    const headers = ['Grievance Reference', 'Company', 'Project Package', 'Category', 'Subject', 'Status', 'Escalation level', 'Assigned officer', 'Submitted at', 'Original deadline', 'Current deadline', 'Remaining SLA working days', 'Breached'];
    const csv = [headers, ...rows.map(row => { const g = withSlaRemaining(row, now, holidays); return [displayReference(g), g.company, g.package, g.category, g.subject, g.status, g.level, g.assignedOfficer, g.submittedAt, g.originalDeadline, g.currentDeadline, g.slaRemainingWorkingDays, g.breached]; })].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="the-clear-path-grievances.csv"', 'X-Content-Type-Options': 'nosniff' }).send(csv);
  }));
  router.get('/grievances/:id', asyncRoute(async (req, res) => {
    const now = await currentTime(models);
    res.json({ grievance: await displayGrievance(withSlaRemaining(await accessible(req), now, await holidaysFor(models))) });
  }));
  router.get('/grievances/:id/acknowledgement.pdf', allowRoles('contractor', 'level1', 'level2', 'level3', 'admin'), asyncRoute(async (req, res) => {
    const g = await accessible(req), now = await currentTime(models), holidays = await holidaysFor(models);
    const [contractor, projectPackage] = await Promise.all([models.User.findById(g.contractor).select('name email').lean(), models.Package.findById(g.package).select('code name').lean()]);
    const pdf = acknowledgementPdf(['The Clear Path - Grievance Acknowledgement', `Grievance Reference: ${displayReference(g)}`, `Contractor: ${contractor?.name || g.contractor}`, `Project Package: ${projectPackage ? projectPackage.code + ' - ' + projectPackage.name : g.package}`, `Submitted: ${new Date(g.submittedAt).toISOString()}`, `Status: ${g.status}`, `Level: ${g.level}`, `Original SLA deadline: ${g.originalDeadline ? new Date(g.originalDeadline).toISOString() : 'Not available'}`, `Current SLA deadline: ${g.currentDeadline ? new Date(g.currentDeadline).toISOString() : 'Not available'}`, `Generated: ${new Date(now).toISOString()}`]);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${displayReference(g)}-acknowledgement.pdf"`, 'X-Content-Type-Options': 'nosniff' }).send(pdf);
  }));
  router.post('/grievances/:id/rating', allowRoles('contractor'), asyncRoute(async (req, res) => {
    const g = await accessible(req);
    const b = body(req, ['rating', 'comment']);
    if (g.status !== 'Closed') fail(409, 'A grievance may be rated after closure');
    if (!Number.isInteger(b.rating) || b.rating < 1 || b.rating > 5) fail(400, 'Rating must be an integer from 1 to 5');
    const comment = b.comment === undefined ? undefined : text(b.comment, 1000);
    const now = await currentTime(models);
    const rating = { value: b.rating, comment, submittedAt: now, actor: req.user._id };
    const updated = await models.Grievance.findOneAndUpdate({ _id: g._id, version: g.version, ...grievanceFilter(req.user), 'satisfactionRating.submittedAt': { $exists: false } }, { $set: { satisfactionRating: rating }, $push: { history: { actor: req.user._id, action: 'rated', previous: null, next: `${b.rating}/5`, at: now } }, $inc: { version: 1 } }, { new: true, runValidators: true }).select(fields);
    if (!updated) fail(409, 'This grievance already has a rating or has changed; reload and retry');
    res.status(201).json({ grievance: updated });
  }));
  async function change(req, res, kind) {
    const b = body(req, kind === 'status' ? ['status', 'text'] : ['text']);
    const g = await accessible(req), now = new Date();
    let next = g.status;
    const message = b.text === undefined ? undefined : text(b.text);
    if (kind === 'reopen') {
      if (g.status !== 'Resolved' || !g.resolvedAt || now - g.resolvedAt > 10 * 86400000 || now < g.resolvedAt) fail(409, 'Resolution dispute window is closed');
      if (!message) fail(400, 'Dispute reason required');
      next = 'Reopened';
    } else if (kind === 'reply') {
      if (!message) fail(400, 'Reply required');
      if (['Resolved', 'Closed'].includes(g.status)) fail(409, 'Use acceptance or dispute for a resolution');
      if (req.user.role === 'contractor' && g.status === 'Awaiting Contractor') next = 'Under Review';
    } else {
      next = b.status;
      if (req.user.role === 'contractor') {
        if (g.status !== 'Resolved' || next !== 'Closed') fail(403, 'Contractor may only accept a resolution');
      } else {
        if (!['level1', 'level2', 'level3'].includes(req.user.role)) fail(403, 'Officer required');
        const transitions = { Submitted: ['Acknowledged'], Acknowledged: ['Under Review'], 'Under Review': ['Awaiting Contractor', 'Resolved'], Reopened: ['Under Review'] };
        if (!transitions[g.status]?.includes(next)) fail(409, 'Invalid status transition');
        if (['Awaiting Contractor', 'Resolved'].includes(next) && !message) fail(400, 'Written response required');
      }
    }
    const set = { status: next };
    if (next === 'Resolved') {
      set.resolvedAt = now;
      set.closureDeadline = deadline(now, 10, await holidaysFor(models));
    }
    if (next === 'Reopened' || next === 'Closed') set.closureDeadline = null;
    if (next === 'Closed') set.closedAt = now;
    const push = { history: { actor: req.user._id, action: kind, previous: g.status, next, at: now } };
    if (g.currentDeadline && next === 'Awaiting Contractor' && g.status !== next) {
      set.pauseStartedAt = now;
      push.slaHistory = { action: 'paused', at: now, level: g.level, previousDeadline: g.currentDeadline, nextDeadline: g.currentDeadline };
    }
    if (g.currentDeadline && g.pauseStartedAt && g.status === 'Awaiting Contractor' && next === 'Under Review') {
      const holidays = await holidaysFor(models);
      const duration = pausedDuration(g.pauseStartedAt, now, holidays);
      set.currentDeadline = extend(g.currentDeadline, duration, holidays);
      set.pauseStartedAt = null;
      push.pauses = { startedAt: g.pauseStartedAt, endedAt: now, workingDays: duration / DAY };
      push.slaHistory = { action: 'resumed', at: now, level: g.level, previousDeadline: g.currentDeadline, nextDeadline: set.currentDeadline, workingDays: duration / DAY };
    }
    if (message) push.messages = { actor: req.user._id, text: message, at: now };
    const action = kind === 'reply' ? 'replied' : next === 'Resolved' ? 'resolved' : next === 'Reopened' ? 'reopened' : next === 'Closed' ? 'accepted.closed' : 'status.changed';
    push.events = makeEvent(g, req.user._id, action, { status: g.status, currentDeadline: g.currentDeadline, closureDeadline: g.closureDeadline }, { ...set, ...(message ? { text: message } : {}) }, now);
    const updated = await models.Grievance.findOneAndUpdate({ _id: g._id, version: g.version, ...grievanceFilter(req.user) }, { $set: set, $push: push, $inc: { version: 1 } }, { new: true, runValidators: true }).select(fields);
    if (!updated) fail(409, 'Grievance changed; reload and retry');
    await deliverBestEffort(models, g._id);
    res.json({ grievance: updated });
  }
  router.patch('/grievances/:id/status', asyncRoute((req, res) => change(req, res, 'status')));
  router.post('/grievances/:id/replies', allowRoles('contractor', 'level1', 'level2', 'level3'), asyncRoute((req, res) => change(req, res, 'reply')));
  router.post('/grievances/:id/reopen', allowRoles('contractor'), asyncRoute((req, res) => change(req, res, 'reopen')));
  router.post('/grievances/:id/attachments', allowRoles('contractor', 'level1', 'level2', 'level3'), asyncRoute(async (req, res) => {
    const g = await accessible(req), b = body(req, ['name', 'mime', 'base64', 'internal']);
    if (b.internal !== undefined && typeof b.internal !== 'boolean') fail(400, 'Invalid visibility');
    if (b.internal && req.user.role === 'contractor') fail(403, 'Officer required');
    if (g.status === 'Closed') fail(409, 'Grievance is closed');
    const name = text(b.name, 120);
    if (/[\\/\r\n\x00-\x1f]/.test(name)) fail(400, 'Invalid filename');
    if (typeof b.base64 !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(b.base64)) fail(400, 'Invalid base64');
    const data = Buffer.from(b.base64, 'base64');
    if (!data.length || data.length > 1024 * 1024) fail(413, 'Attachment limit is 1 MiB');
    const valid = b.mime === 'application/pdf' && /\.pdf$/i.test(name) && data.subarray(0, 5).toString() === '%PDF-' || b.mime === 'image/png' && /\.png$/i.test(name) && data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) || b.mime === 'image/jpeg' && /\.jpe?g$/i.test(name) && data.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
    if (!valid) fail(400, 'Only matching PDF, PNG or JPEG files are supported');
    const a = await models.Attachment.create({ grievance: g._id, uploadedBy: req.user._id, name, mime: b.mime, size: data.length, data, internal: b.internal || false, events: [makeEvent(g, req.user._id, b.internal ? 'internal.attachment.added' : 'attachment.added', null, { name, mime: b.mime, size: data.length }, await currentTime(models), Boolean(b.internal))] });
    await deliverBestEffort(models, g._id);
    res.status(201).json({ attachment: { _id: a._id, name, mime: a.mime, size: a.size, internal: a.internal } });
  }));
  router.get('/grievances/:id/attachments', asyncRoute(async (req, res) => {
    const g = await accessible(req);
    res.json({ attachments: await models.Attachment.find({ grievance: g._id, ...(req.user.role === 'contractor' ? { internal: false } : {}) }).select('name mime size internal uploadedBy createdAt') });
  }));
  router.get('/grievances/:id/attachments/:attachmentId', asyncRoute(async (req, res) => {
    const g = await accessible(req);
    const a = await models.Attachment.findOne({ _id: id(req.params.attachmentId), grievance: g._id, ...(req.user.role === 'contractor' ? { internal: false } : {}) }).select('+data');
    if (!a) fail(404, 'Attachment not found');
    res.set({ 'Content-Type': a.mime, 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(a.name), 'Content-Security-Policy': "sandbox; default-src 'none'" }).send(a.data);
  }));
  return router;
};
module.exports.similarity = similarity;
module.exports.duplicateBlockingEnabled = duplicateBlockingEnabled;
module.exports.nextGrievanceNumber = nextGrievanceNumber;
