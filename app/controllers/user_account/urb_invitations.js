const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { Op } = require('sequelize');
const db = require('../../models');
const { lockAccounts, normalizeEmail, existingIdentity } = require('../../services/accounts/identity');
const rateLimit = require('../../middlewares/invitation_rate_limit');
const text = value => typeof value === 'string' ? value.trim() : '';
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const unavailable = () => fail(410, 'This invitation is unavailable. Contact the administrator for a new invitation.');
const hash = token => crypto.createHash('sha256').update(token).digest('hex');
const statusOf = (invite, now = Date.now()) => invite.accepted_at ? 'Accepted' : invite.revoked_at ? 'Revoked' : new Date(invite.expires_at).getTime() <= now ? 'Expired' : 'Pending';
const safe = invite => Object.fromEntries(['id', 'email', 'issuer_id', 'expires_at', 'accepted_at', 'accepted_account_id', 'revoked_at', 'revoked_by', 'created_at'].map(key => [key, invite[key]]));
const options = transaction => ({ transaction, logging: false });
const handler = fn => async (req, res) => {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  try { await fn(req, res); } catch (error) {
    const conflict = error.name === 'SequelizeUniqueConstraintError' || error.message === 'User Already Exists.';
    res.status(error.status || (conflict ? 409 : 500)).json({ message: error.status ? error.message : conflict ? 'That username or email is already in use.' : 'The invitation operation could not be completed. Please try again.' });
  }
};
async function requireIssuer(invite, transaction) {
  const issuer = await db.UserAccount.findByPk(invite.issuer_id, options(transaction));
  const role = issuer && await db.UserRole.findByPk(issuer.role_id, options(transaction));
  if (!issuer?.active || role?.role_name !== 'Administrator') unavailable();
}
async function validInvitation(token, transaction, lock = false) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) unavailable();
  const invite = await db.UrbInvitation.findOne({ where: { token_hash: hash(token) }, ...options(transaction), ...(lock ? { lock: transaction.LOCK.UPDATE } : {}) });
  if (!invite || statusOf(invite) !== 'Pending') unavailable();
  await requireIssuer(invite, transaction);
  return invite;
}
async function audit(req, invite, action, transaction, account) {
  await db.AdminAudit.create({ actor_id: account?.id || req.user.id, actor_name: account?.username || req.user.username,
    action, resource: 'urb_invitations', resource_id: invite.id,
    changes: JSON.stringify({ email: invite.email, issuer_id: invite.issuer_id, status: statusOf(invite), accepted_account_id: invite.accepted_account_id || null })
  }, options(transaction));
}
function frontendOrigin() {
  let url;
  try { url = new URL(process.env.FRONTEND_URL || (process.env.NODE_ENV !== 'production' ? 'http://localhost:3002' : '')); } catch { fail(503, 'The frontend origin is not configured.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash || (process.env.NODE_ENV === 'production' && url.protocol !== 'https:')) fail(503, 'Configure a valid frontend origin using HTTPS in production.');
  return url.origin;
}
async function issue(req, transaction, email) {
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address.');
  if (await existingIdentity(email, null, transaction)) fail(409, 'This email already belongs to an account. Manage the existing account in Users instead.');
  const pending = await db.UrbInvitation.findOne({ where: { email, accepted_at: null, revoked_at: null, expires_at: { [Op.gt]: new Date() } }, ...options(transaction) });
  if (pending) fail(409, 'A pending invitation already exists. Replace or revoke it from URB invitations.');
  const origin = frontendOrigin();
  const token = crypto.randomBytes(32).toString('base64url');
  const invite = await db.UrbInvitation.create({ email, token_hash: hash(token), issuer_id: req.user.id, expires_at: new Date(Date.now() + 72 * 60 * 60 * 1000) }, options(transaction));
  await audit(req, invite, 'invite_issued', transaction);
  return { invitation: { ...safe(invite), status: statusOf(invite) }, link: `${origin}/register/urb#token=${token}` };
}
const list = handler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1), pageSize = 20;
  const result = await db.UrbInvitation.findAndCountAll({ attributes: { exclude: ['token_hash'] }, order: [['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize, logging: false });
  const issuerIds = [...new Set(result.rows.map(row => row.issuer_id))];
  const issuers = issuerIds.length ? await db.UserAccount.findAll({ where: { id: issuerIds }, attributes: ['id', 'username'], paranoid: false, logging: false }) : [];
  res.json({ rows: result.rows.map(row => ({ ...safe(row), status: statusOf(row), issuer: issuers.find(issuer => issuer.id === row.issuer_id)?.username || `Account #${row.issuer_id}` })), total: result.count, page, pageSize });
});
const create = handler(async (req, res) => {
  const result = await db.sequelize.transaction({ logging: false }, async transaction => {
    await lockAccounts(transaction);
    await requireIssuer({ issuer_id: req.user.id }, transaction);
    return issue(req, transaction, normalizeEmail((req.body || {}).email));
  });
  res.status(201).json(result);
});
function change(replace) {
  return handler(async (req, res) => {
    if (!/^[1-9]\d*$/.test(req.params.id)) fail(404, 'Invitation not found.');
    const result = await db.sequelize.transaction({ logging: false }, async transaction => {
      await lockAccounts(transaction);
      await requireIssuer({ issuer_id: req.user.id }, transaction);
      const invite = await db.UrbInvitation.findByPk(req.params.id, { ...options(transaction), lock: transaction.LOCK.UPDATE });
      if (!invite) fail(404, 'Invitation not found.');
      if (invite.accepted_at) fail(409, 'This invitation was accepted. Manage the account in Users.');
      if (!replace && statusOf(invite) !== 'Pending') fail(409, 'Only pending invitations can be revoked.');
      if (!invite.revoked_at) {
        await invite.update({ revoked_at: new Date(), revoked_by: req.user.id }, options(transaction));
      }
      await audit(req, invite, replace ? 'invite_replaced' : 'invite_revoked', transaction);
      return replace ? issue(req, transaction, invite.email) : { message: 'Invitation revoked.' };
    });
    res.status(replace ? 201 : 200).json(result);
  });
}
const validate = handler(async (req, res) => {
  const invite = await validInvitation((req.body || {}).token);
  res.json({ email: invite.email, expires_at: invite.expires_at });
});
const register = handler(async (req, res) => {
  const body = req.body || {};
  if (['email', 'role_id', 'role', 'role_name', 'active', 'user_account_id'].some(field => Object.prototype.hasOwnProperty.call(body, field))) fail(400, 'The invitation fixes your email and URB role.');
  // Check the token before performing costly password hashing; recheck under lock below.
  await validInvitation(body.token);
  const username = text(body.username), first_name = text(body.first_name), last_name = text(body.last_name), middle_name = text(body.middle_name), contact_number = text(body.contact_number);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!/^[a-z0-9_.-]{3,64}$/i.test(username)) fail(400, 'Use 3–64 letters, numbers, dots, underscores, or hyphens for your username.');
  if (!first_name || !last_name || [first_name, last_name, middle_name].some(value => value.length > 100)) fail(400, 'Enter your first and last names, up to 100 characters each.');
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) fail(400, 'Use a password with at least 8 characters and at most 72 bytes.');
  if (body.confirm_password !== password) fail(400, 'The passwords do not match.');
  if (contact_number.length > 32) fail(400, 'Contact number must be at most 32 characters.');
  const dept_id = body.dept_id == null || body.dept_id === '' ? null : /^[1-9]\d*$/.test(String(body.dept_id)) ? Number(body.dept_id) : NaN;
  if (dept_id !== null && !Number.isSafeInteger(dept_id)) fail(400, 'Select a valid department.');
  const passwordHash = await bcrypt.hash(password, 10);
  await db.sequelize.transaction({ logging: false }, async transaction => {
    await lockAccounts(transaction);
    const invite = await validInvitation(body.token, transaction, true);
    const role = await db.UserRole.findByPk(8, options(transaction));
    if (!role) fail(503, 'The URB role is unavailable. Contact the administrator.');
    if (await existingIdentity(invite.email, username, transaction)) fail(409, 'That username or email is already in use. Contact the administrator if your email already has an account.');
    if (dept_id !== null) {
      const department = await db.Departments.findOne({ where: { id: dept_id, active: true }, ...options(transaction) });
      const college = department && await db.Colleges.findOne({ where: { id: department.college_id, active: true }, ...options(transaction) });
      if (!college) fail(400, 'Select a department in an active college.');
    }
    const account = await db.UserAccount.create({ username, email: invite.email, password: passwordHash, role_id: 8, active: true, created_by: invite.issuer_id }, options(transaction));
    await db.User.create({ user_account_id: account.id, first_name, last_name, middle_name, contact_number, dept_id, created_by: invite.issuer_id }, options(transaction));
    await invite.update({ accepted_at: new Date(), accepted_account_id: account.id }, options(transaction));
    await audit(req, invite, 'invite_accepted', transaction, account);
  });
  res.status(201).json({ message: 'Your URB member account is ready. You can sign in now.' });
});
const noStore = (req, res, next) => { res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); next(); };
module.exports = { list, create, revoke: change(false), replace: change(true), validate, register, statusOf, frontendOrigin, noStore,
  publicLimit: rateLimit({ limit: 30, windowMs: 15 * 60 * 1000 }),
  issueLimit: rateLimit({ limit: 20, windowMs: 60 * 60 * 1000, key: req => req.user.id }) };
