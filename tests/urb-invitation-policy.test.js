const test = require('node:test');
const assert = require('node:assert/strict');
const { statusOf, frontendOrigin } = require('../app/controllers/user_account/urb_invitations');
test('expiry boundary and terminal invitation states', () => {
  const invite = { expires_at: new Date(1000) };
  assert.equal(statusOf(invite, 999), 'Pending');
  assert.equal(statusOf(invite, 1000), 'Expired');
  assert.equal(statusOf({ ...invite, revoked_at: new Date(500) }, 999), 'Revoked');
  assert.equal(statusOf({ ...invite, accepted_at: new Date(500) }, 999), 'Accepted');
});
test('production invitation links use only an explicitly configured HTTPS origin', () => {
  const oldEnv = process.env.NODE_ENV, oldOrigin = process.env.FRONTEND_URL;
  try {
    process.env.NODE_ENV = 'production';
    for (const value of ['', 'http://portal.example', 'https://user:password@portal.example', 'https://portal.example/path', 'https://portal.example?query=value', 'https://portal.example#fragment']) {
      process.env.FRONTEND_URL = value;
      assert.throws(frontendOrigin);
    }
    process.env.FRONTEND_URL = 'https://portal.example/';
    assert.equal(frontendOrigin(), 'https://portal.example');
  } finally {
    if (oldEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = oldEnv;
    if (oldOrigin === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = oldOrigin;
  }
});
