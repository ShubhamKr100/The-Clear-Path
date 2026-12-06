const express = require('express');
const { randomBytes } = require('node:crypto');
const { hashPassword, verifyPassword, digest, publicUser, asyncRoute, authenticate, allowRoles } = require('../security');

module.exports = function authRoutes(models) {
  const router = express.Router();
  // Bounded per-process throttle; authentication expiry always uses real time.
  const attempts = new Map();
  router.post('/auth/login', asyncRoute(async (req, res) => {
    const key = req.ip;
    const now = Date.now();
    for (const [ip, value] of attempts) if (value.until <= now) attempts.delete(ip);
    const attempt = attempts.get(key) || { count: 0, until: now + 15 * 60 * 1000 };
    if (attempt.count >= 10 || attempts.size >= 10000 && !attempts.has(key)) return res.status(429).json({ message: 'Too many attempts; try again later' });
    attempt.count++; attempts.set(key, attempt);
    const { email, password } = req.body;
    if (typeof email !== 'string' || typeof password !== 'string') return res.status(400).json({ message: 'Email and password required' });
    const user = await models.User.findOne({ email: email.trim().toLowerCase(), active: true }).select('+passwordHash');
    // Perform password derivation even for unknown users to reduce timing disclosure.
    const valid = await verifyPassword(password, user?.passwordHash || 'scrypt:00000000000000000000000000000000:' + '00'.repeat(64));
    if (!user || !valid) return res.status(401).json({ message: 'Invalid email or password' });
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(now + 8 * 60 * 60 * 1000);
    await models.Session.create({ user: user._id, tokenHash: digest(token), expiresAt });
    attempts.delete(key);
    res.set('Cache-Control', 'no-store').json({ token, expiresAt, user: publicUser(user) });
  }));
  router.use(authenticate(models));
  router.get('/auth/me', (req, res) => res.set('Cache-Control', 'no-store').json({ user: publicUser(req.user) }));
  router.post('/auth/logout', asyncRoute(async (req, res) => {
    await models.Session.deleteOne({ _id: req.session._id }); res.status(204).end();
  }));
  router.get('/admin/users', allowRoles('admin'), asyncRoute(async (req, res) => {
    const users = await models.User.find().sort({ _id: 1 }).limit(100);
    const companies = await models.Company.find({ _id: { $in: users.map(user => user.company).filter(Boolean) } }).select('name').lean();
    const names = new Map(companies.map(company => [String(company._id), company.name]));
    res.json({ users: users.map(user => ({ ...publicUser(user, true), companyName: names.get(String(user.company)) || null })) });
  }));
  router.post('/admin/users', allowRoles('admin'), asyncRoute(async (req, res) => {
    const { name, email, password, role, company } = req.body;
    if (company && !await models.Company.exists({ _id: company })) return res.status(400).json({ message: 'Company does not exist' });
    const user = await models.User.create({ name, email, role, company, passwordHash: await hashPassword(password) });
    await models.AuditLog.create({ actor: req.user._id, action: 'user.created', entity: 'User', entityId: user._id, next: publicUser(user) });
    res.status(201).json({ user: publicUser(user) });
  }));
  return router;
};
