const { randomBytes, scrypt: derive, timingSafeEqual, createHash } = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(derive);
const digest = token => createHash('sha256').update(token).digest('hex');
async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) throw Object.assign(new Error('Password must contain 12–128 characters'), { status: 400 });
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, 64);
  return `scrypt:${salt}:${key.toString('hex')}`;
}
async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || password.length > 128) return false;
  const [, salt, hash] = stored.split(':');
  const actual = await scrypt(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
const publicUser = (user, includePackages = false) => ({ id: String(user._id), name: user.name, email: user.email, role: user.role, company: user.company ? String(user.company) : null, ...(includePackages ? { packages: (user.packages || []).map(String), active: user.active !== false } : {}) });
const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
function authenticate(models) {
  return asyncRoute(async (req, res, next) => {
    const header = req.get('authorization') || '';
    if (!/^Bearer [a-f0-9]{64}$/.test(header)) return res.status(401).json({ message: 'Authentication required' });
    const session = await models.Session.findOne({ tokenHash: digest(header.slice(7)), expiresAt: { $gt: new Date() } });
    const user = session && await models.User.findOne({ _id: session.user, active: true });
    if (!user) return res.status(401).json({ message: 'Invalid or expired session' });
    req.user = user; req.session = session; next();
  });
}
const allowRoles = (...roles) => (req, res, next) => roles.includes(req.user.role) ? next() : res.status(403).json({ message: 'Access denied' });
function grievanceFilter(user) {
  if (user.role === 'contractor') return { company: user.company };
  if (user.role === 'admin') return {};
  return { assignedOfficer: user._id };
}
module.exports = { hashPassword, verifyPassword, digest, publicUser, asyncRoute, authenticate, allowRoles, grievanceFilter };
