require('dotenv').config();
const assert = require('node:assert/strict');
if (!['127.0.0.1', 'localhost'].includes(process.env.DB_HOST) || process.env.DB_DATABASE !== 'adamsoncr_local') throw new Error('Invitation integration tests require adamsoncr_local on localhost.');
const db = require('../app/models');
db.sequelize.options.logging = false;
const app = require('../app');
const { Op } = require('sequelize');
const crypto = require('crypto');
const prefix = `urb_inv_${Date.now()}`;
const email = suffix => `${prefix}_${suffix}@example.test`;
let server, base, adminToken, researcherToken;
const accounts = [];
async function request(path, method = 'GET', body, token = adminToken) {
  const response = await fetch(`${base}/${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, data: await response.json(), headers: response.headers };
}
async function expect(path, method, body, status, token) {
  const r = await request(path, method, body, token);
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(r.data)}`);
  return r;
}
async function issue(suffix) {
  return (await expect('admin/urb-invitations', 'POST', { email: email(suffix) }, 201)).data;
}
const tokenOf = result => new URL(result.link).hash.slice(7);
const registration = (token, suffix = 'member') => ({ token, username: `${prefix}_${suffix}`, first_name: 'Invited', last_name: 'Member', password: 'password123', confirm_password: 'password123' });
async function main() {
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
  adminToken = (await expect('user/login', 'POST', { username: 'local_admin', password: 'password' }, 200, null)).data.token;
  researcherToken = (await expect('user/login', 'POST', { username: 'local_researcher', password: 'password' }, 200, null)).data.token;
  await expect('admin/urb-invitations', 'GET', null, 401, null);
  for (const path of ['admin/urb-invitations', 'admin/urb-invitations/1/replace', 'admin/urb-invitations/1/revoke']) await expect(path, 'POST', { email: email('denied') }, 403, researcherToken);
  await expect('admin/urb-invitations', 'GET', null, 403, researcherToken);
  const first = await issue('first');
  assert.equal(new URL(first.link).pathname, '/register/urb');
  assert.equal(new URL(first.link).search, '');
  assert.match(tokenOf(first), /^[A-Za-z0-9_-]{43}$/);
  const stored = await db.UrbInvitation.findByPk(first.invitation.id);
  assert.equal(stored.token_hash, crypto.createHash('sha256').update(tokenOf(first)).digest('hex'));
  assert.ok(!JSON.stringify(stored).includes(tokenOf(first)));
  assert.ok(Math.abs(new Date(stored.expires_at) - new Date(stored.created_at) - 72 * 3600000) < 10000);
  await expect('admin/urb-invitations', 'POST', { email: email('first').toUpperCase() }, 409);
  await expect('admin/urb-invitations', 'POST', { email: 'invalid' }, 400);
  for (let i = 0; i < 2; i++) {
    const checked = await expect('user/urb-invitations/validate', 'POST', { token: tokenOf(first) }, 200, null);
    assert.equal(checked.headers.get('cache-control'), 'no-store');
  }
  const body = registration(tokenOf(first));
  await expect('user/register/urb', 'POST', { ...body, username: 'local_researcher' }, 409, null);
  await expect('user/register/urb', 'POST', { ...body, role_id: 1 }, 400, null);
  await expect('user/register/urb', 'POST', { ...body, email: email('different') }, 400, null);
  await expect('user/register/urb', 'POST', { ...body, confirm_password: 'different' }, 400, null);
  await expect('user/register/urb', 'POST', { ...body, password: 'é'.repeat(37), confirm_password: 'é'.repeat(37) }, 400, null);
  await expect('user/register/urb', 'POST', { ...body, dept_id: 999999999 }, 400, null);
  const responses = await Promise.all([request('user/register/urb', 'POST', body, null), request('user/register/urb', 'POST', body, null)]);
  assert.deepEqual(responses.map(r => r.status).sort(), [201, 410]);
  assert.equal(responses.find(r => r.status === 201).data.token, undefined);
  const member = await db.UserAccount.findOne({ where: { username: body.username } });
  accounts.push(member.id);
  assert.equal(member.role_id, 8);
  assert.equal(member.email, email('first'));
  assert.equal((await db.User.findOne({ where: { user_account_id: member.id } })).dept_id, null);
  await expect('user/register/urb', 'POST', body, 410, null);
  await expect(`admin/urb-invitations/${first.invitation.id}/revoke`, 'POST', {}, 409);
  await expect(`admin/urb-invitations/${first.invitation.id}/replace`, 'POST', {}, 409);
  await expect('admin/urb-invitations', 'POST', { email: member.email }, 409);
  await member.update({ active: false });
  await expect('admin/urb-invitations', 'POST', { email: member.email }, 409);
  await member.update({ active: true });
  await expect('user/login', 'POST', { username: body.username, password: body.password }, 200, null);
  const members = await expect('research/urb-members', 'GET', null, 200, (await request('user/login', 'POST', { username: 'local_crd_staff', password: 'password' }, null)).data.token);
  assert.ok(members.data.members.some(row => row.UserAccount.id === member.id));
  const second = await issue('second');
  const replacement = (await expect(`admin/urb-invitations/${second.invitation.id}/replace`, 'POST', {}, 201)).data;
  await expect('user/urb-invitations/validate', 'POST', { token: tokenOf(second) }, 410, null);
  await expect(`admin/urb-invitations/${replacement.invitation.id}/revoke`, 'POST', {}, 200);
  await expect('user/urb-invitations/validate', 'POST', { token: tokenOf(replacement) }, 410, null);
  const afterRevocation = (await expect(`admin/urb-invitations/${replacement.invitation.id}/replace`, 'POST', {}, 201)).data;
  await expect('user/urb-invitations/validate', 'POST', { token: tokenOf(afterRevocation) }, 200, null);
  assert.equal(await db.AdminAudit.count({ where: { resource: 'urb_invitations', resource_id: replacement.invitation.id, action: 'invite_replaced' } }), 1);
  const expired = await issue('expired');
  await db.UrbInvitation.update({ expires_at: new Date(Date.now() - 1) }, { where: { id: expired.invitation.id } });
  await expect('user/urb-invitations/validate', 'POST', { token: tokenOf(expired) }, 410, null);
  const rollback = await issue('rollback');
  const originalCreate = db.User.create;
  db.User.create = async () => { throw new Error('Simulated profile failure'); };
  try { await expect('user/register/urb', 'POST', registration(tokenOf(rollback), 'rollback'), 500, null); } finally { db.User.create = originalCreate; }
  assert.equal(await db.UserAccount.count({ where: { username: `${prefix}_rollback` } }), 0);
  assert.equal((await db.UrbInvitation.findByPk(rollback.invitation.id)).accepted_at, null);
  await expect('user/register/urb', 'POST', registration(tokenOf(rollback), 'rollback'), 201, null);
  accounts.push((await db.UserAccount.findOne({ where: { username: `${prefix}_rollback` } })).id);
  const invalidIssuer = await issue('issuer');
  // Use an isolated issuer rather than deactivate the real local administrator.
  const issuer = await db.UserAccount.create({ username: `${prefix}_issuer`, email: email('issuer_account'), password: 'unused', active: false, role_id: 1 });
  accounts.push(issuer.id);
  await db.UrbInvitation.update({ issuer_id: issuer.id }, { where: { id: invalidIssuer.invitation.id } });
  await expect('user/urb-invitations/validate', 'POST', { token: tokenOf(invalidIssuer) }, 410, null);
  await issuer.update({ active: true, role_id: 8 });
  await expect('user/register/urb', 'POST', registration(tokenOf(invalidIssuer), 'invalid_issuer'), 410, null);
  const conflict = await issue('conflict');
  const existing = await db.UserAccount.create({ username: `${prefix}_conflict`, email: email('conflict'), password: 'unused', active: false, role_id: 2 });
  accounts.push(existing.id);
  await expect('user/register/urb', 'POST', registration(tokenOf(conflict), 'conflict_attempt'), 409, null);
  await expect('user/urb-invitations/validate', 'POST', { token: 'bad' }, 410, null);
  // Different registration paths must not claim the same email concurrently.
  const race = await issue('identity_race');
  const raceResults = await Promise.all([
    request('user/register/urb', 'POST', registration(tokenOf(race), 'identity_urb'), null),
    request('admin/users', 'POST', { username: `${prefix}_identity_admin`, email: email('identity_race'), first_name: 'Admin', last_name: 'Created', role_id: 8, password: 'password123', active: true })
  ]);
  assert.equal(raceResults.filter(row => row.status === 200 || row.status === 201).length, 1);
  assert.equal(raceResults.filter(row => row.status === 409).length, 1);
  assert.equal(await db.UserAccount.count({ where: { email: email('identity_race') } }), 1);
  // Public registration can never select the URB role, even with injected fields.
  const affiliations = (await request('user/register/researcher', 'GET', null, null)).data;
  assert.ok(affiliations.departments.length);
  const publicBody = { ...registration('', 'public'), email: email('public'), dept_id: affiliations.departments[0].id, role_id: 8 };
  await expect('user/register/researcher', 'POST', publicBody, 201, null);
  assert.equal((await db.UserAccount.findOne({ where: { username: publicBody.username } })).role_id, 2);
  await expect('user/register/researcher', 'POST', { ...publicBody, username: `${prefix}_public_duplicate`, email: member.email.toUpperCase() }, 409, null);
  // Invalid JSON must not reflect submitted secrets in an error payload.
  const malformed = await fetch(`${base}/user/register/urb`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"token":"secret-marker",' });
  assert.equal(malformed.status, 400);
  assert.ok(!(await malformed.text()).includes('secret-marker'));
  // Express trims req.url inside routers; logging must use the original canonical path.
  const originalWrite = process.stdout.write;
  let capturedLog = '';
  try {
    process.stdout.write = (chunk, ...args) => {
      capturedLog += String(chunk);
      const callback = args.find(value => typeof value === 'function');
      if (callback) callback();
      return true;
    };
    const logCheck = await fetch(`${base}/user/urb-invitations/validate?token=query-secret-marker`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Referer: 'https://example.test/referrer-secret-marker' },
      body: JSON.stringify({ token: 'body-secret-marker' })
    });
    await logCheck.text();
    assert.equal(logCheck.status, 410);
    await new Promise(resolve => setImmediate(resolve));
  } finally { process.stdout.write = originalWrite; }
  assert.ok(capturedLog.includes('/api/v1/user/urb-invitations/validate'));
  for (const marker of ['query-secret-marker', 'referrer-secret-marker', 'body-secret-marker']) assert.ok(!capturedLog.includes(marker));
  const listed = (await expect('admin/urb-invitations', 'GET', null, 200)).data;
  assert.ok(listed.rows.some(row => row.status === 'Accepted'));
  assert.ok(!JSON.stringify(listed).includes('token_hash'));
  const audits = await db.AdminAudit.findAll({ where: { resource: 'urb_invitations' } });
  for (const invite of [first, second, replacement]) assert.ok(!JSON.stringify(audits).includes(tokenOf(invite)));
  assert.ok(audits.some(row => row.action === 'invite_accepted'));
  // Shared public budget must reject requests after 30 attempts, without echoing secrets.
  let limited;
  for (let i = 0; i < 31; i++) { limited = await request('user/urb-invitations/validate', 'POST', { token: 'bad' }, null); if (limited.status === 429) break; }
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  let issuanceLimited;
  for (let i = 0; i < 21; i++) { issuanceLimited = await request('admin/urb-invitations', 'POST', { email: 'invalid' }); if (issuanceLimited.status === 429) break; }
  assert.equal(issuanceLimited.status, 429);
  assert.ok(Number(issuanceLimited.headers.get('retry-after')) > 0);
  console.log('URB invitation integration checks passed.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(async () => {
  try {
    const invites = await db.UrbInvitation.findAll({ where: { email: { [Op.like]: `${prefix}%` } } });
    if (invites.length) await db.AdminAudit.destroy({ where: { resource: 'urb_invitations', resource_id: invites.map(row => row.id) }, force: true });
    await db.UrbInvitation.destroy({ where: { email: { [Op.like]: `${prefix}%` } }, force: true });
    const fixtures = await db.UserAccount.findAll({ where: { username: { [Op.like]: `${prefix}%` } }, paranoid: false });
    const ids = [...new Set([...accounts, ...fixtures.map(row => row.id)])];
    if (ids.length) { await db.AdminAudit.destroy({ where: { resource: 'users', resource_id: ids }, force: true }); await db.User.destroy({ where: { user_account_id: ids }, force: true }); await db.UserAccount.destroy({ where: { id: ids }, force: true }); }
  } finally { if (server) await new Promise(resolve => server.close(resolve)); await db.sequelize.close(); }
});
