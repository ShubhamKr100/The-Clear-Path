const express = require('express');
const { ROLES } = require('../models');
const { hashPassword, publicUser, authenticate, allowRoles, asyncRoute, grievanceFilter } = require('../security');
const { currentTime } = require('../services/clock');
const { dashboard } = require('../services/dashboard');
const { monthKey, safeReportRow } = require('../services/reporting');
const ExcelJS = require('exceljs');

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const objectId = value => { if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value)) fail(400, 'Invalid identifier'); return value; };
const clean = (value, label, max = 200) => { if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail(400, `Invalid ${label}`); return value.trim(); };
const body = (req, allowed) => { if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).some(key => !allowed.includes(key))) fail(400, 'Unexpected request fields'); return req.body; };
const ids = async (models, values, name) => {
  if (!Array.isArray(values) || values.some(value => !/^[a-f\d]{24}$/i.test(value)) || new Set(values).size !== values.length) fail(400, `Invalid ${name}`);
  if (await models[name].countDocuments({ _id: { $in: values } }) !== values.length) fail(400, `Unknown ${name.toLowerCase()} reference`);
  return values;
};

const reportProjection = 'number company package category otherCategory subject amount status level assignedOfficer submittedAt resolvedAt originalDeadline currentDeadline breached';
const reportQuery = (models, user) => models.Grievance.find(grievanceFilter(user)).select(reportProjection)
  .populate('company', 'name').populate('package', 'code name').populate('assignedOfficer', 'name').lean();
const writeWorkbook = async (res, filename, sheetName, columns, rows) => {
  res.status(200).set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${filename}"` });
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: res, useStyles: true });
  const sheet = workbook.addWorksheet(sheetName);
  sheet.columns = columns;
  for (const row of rows) sheet.addRow(row).commit();
  sheet.commit();
  await workbook.commit();
};
const reportColumns = Object.keys(safeReportRow({ number: '', category: '', subject: '', status: '', level: 0 }));
const columnsFor = () => reportColumns.map(header => ({ header, key: header, width: Math.min(32, Math.max(14, header.length + 2)) }));

module.exports = models => {
  const router = express.Router();
  router.use(authenticate(models), allowRoles('admin'));

  router.get('/admin/reports/register.xlsx', asyncRoute(async (req, res) => {
    const rows = (await reportQuery(models, req.user)).map(row => safeReportRow(row));
    await writeWorkbook(res, 'grievance-register.xlsx', 'Register', columnsFor(), rows);
  }));
  router.get('/admin/reports/monthly.xlsx', asyncRoute(async (req, res) => {
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month || '')) ? String(req.query.month) : null;
    if (!month) return res.status(400).json({ message: 'Select a valid report month in YYYY-MM format.' });
    const rows = (await reportQuery(models, req.user)).filter(row => monthKey(row.submittedAt) === month).map(row => safeReportRow(row));
    await writeWorkbook(res, `grievances-${month}.xlsx`, 'Monthly report', columnsFor(), rows);
  }));
  router.get('/admin/reports/pending-payment.xlsx', asyncRoute(async (req, res) => {
    const rows = (await reportQuery(models, req.user)).filter(row => row.category === 'Payment delay' && !['Resolved', 'Closed'].includes(row.status)).map(row => safeReportRow(row));
    await writeWorkbook(res, 'pending-payment-grievances.xlsx', 'Pending payment', columnsFor(), rows);
  }));
  router.get('/admin/reports/officer-performance.xlsx', asyncRoute(async (req, res) => {
    const summary = await dashboard(models, req.user, await currentTime(models));
    const rows = summary.officerPerformance.map(row => ({
      'Officer name': row.name,
      'Assigned grievances': row.assigned,
      'Resolved grievances': row.resolved,
      'SLA compliance %': row.slaComplianceRate === null ? null : row.slaComplianceRate * 100,
      'Average resolution working days': row.averageResolutionWorkingDays
    }));
    const columns = Object.keys(rows[0] || { 'Officer name': '', 'Assigned grievances': 0, 'Resolved grievances': 0, 'SLA compliance %': 0, 'Average resolution working days': 0 }).map(header => ({ header, key: header, width: 28 }));
    await writeWorkbook(res, 'officer-performance.xlsx', 'Officer performance', columns, rows);
  }));

  router.get('/admin/companies', asyncRoute(async (req, res) => res.json({ companies: await models.Company.find().sort({ name: 1 }) })));
  router.post('/admin/companies', asyncRoute(async (req, res) => {
    const b = body(req, ['name']);
    res.status(201).json({ company: await models.Company.create({ name: clean(b.name, 'company name') }) });
  }));
  router.patch('/admin/companies/:id', asyncRoute(async (req, res) => {
    const b = body(req, ['name']);
    const company = await models.Company.findByIdAndUpdate(objectId(req.params.id), { $set: { name: clean(b.name, 'company name') } }, { new: true, runValidators: true });
    if (!company) fail(404, 'Company not found');
    res.json({ company });
  }));

  router.get('/admin/packages', asyncRoute(async (req, res) => res.json({ packages: await models.Package.find().sort({ code: 1 }) })));
  router.post('/admin/packages', asyncRoute(async (req, res) => {
    const b = body(req, ['code', 'name', 'companies']);
    res.status(201).json({ package: await models.Package.create({ code: clean(b.code, 'package code', 60), name: clean(b.name, 'package name'), companies: await ids(models, b.companies || [], 'Company') }) });
  }));
  router.patch('/admin/packages/:id', asyncRoute(async (req, res) => {
    const b = body(req, ['code', 'name', 'companies']);
    const record = await models.Package.findByIdAndUpdate(objectId(req.params.id), { $set: { code: clean(b.code, 'package code', 60), name: clean(b.name, 'package name'), companies: await ids(models, b.companies || [], 'Company') } }, { new: true, runValidators: true });
    if (!record) fail(404, 'Package not found');
    res.json({ package: record });
  }));

  router.patch('/admin/users/:id', asyncRoute(async (req, res) => {
    const b = body(req, ['name', 'email', 'password', 'role', 'company', 'packages', 'active']);
    const user = await models.User.findById(objectId(req.params.id));
    if (!user) fail(404, 'User not found');
    if (String(user._id) === String(req.user._id) && b.active === false) fail(409, 'You cannot deactivate your own account');
    const set = {};
    if (b.name !== undefined) set.name = clean(b.name, 'name');
    if (b.email !== undefined) set.email = clean(b.email, 'email', 240).toLowerCase();
    if (b.password !== undefined) set.passwordHash = await hashPassword(b.password);
    if (b.role !== undefined) { if (!ROLES.includes(b.role)) fail(400, 'Invalid role'); set.role = b.role; }
    const role = set.role || user.role;
    if (b.company !== undefined) { if (b.company !== null) { objectId(b.company); if (!await models.Company.exists({ _id: b.company })) fail(400, 'Company does not exist'); } set.company = b.company; }
    if (role === 'contractor' && (set.company === null || (set.company === undefined && !user.company))) fail(400, 'Contractors require a company');
    if (b.packages !== undefined) set.packages = await ids(models, b.packages, 'Package');
    if (role !== 'contractor') set.packages = [];
    if (b.active !== undefined) { if (typeof b.active !== 'boolean') fail(400, 'Invalid active flag'); set.active = b.active; }
    const updated = await models.User.findByIdAndUpdate(user._id, { $set: set }, { new: true, runValidators: true });
    res.json({ user: publicUser(updated, true) });
  }));
  return router;
};
