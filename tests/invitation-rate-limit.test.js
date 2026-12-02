const test = require('node:test');
const assert = require('node:assert/strict');
const rateLimit = require('../app/middlewares/invitation_rate_limit');
test('invitation limits isolate clients, reject excess requests, and reset after the window', () => {
  let time = 0, calls = 0, status, headers = {}, payload;
  const middleware = rateLimit({ limit: 2, windowMs: 10000, now: () => time });
  const response = { set: (key, value) => { headers[key] = value; }, status: value => { status = value; return response; }, json: value => { payload = value; } };
  const hit = ip => middleware({ ip }, response, () => calls++);
  hit('one'); hit('one'); hit('one');
  assert.equal(calls, 2); assert.equal(status, 429); assert.equal(headers['Retry-After'], '10'); assert.match(payload.message, /Try again/);
  hit('two'); assert.equal(calls, 3);
  time = 10000; hit('one'); assert.equal(calls, 4);
});
test('full rate-limit storage fails closed without evicting an existing client', () => {
  let calls = 0, status;
  const middleware = rateLimit({ limit: 1, windowMs: 1000, capacity: 1, now: () => 0 });
  const response = { set() {}, status(value) { status = value; return this; }, json() {} };
  middleware({ ip: 'one' }, response, () => calls++);
  middleware({ ip: 'two' }, response, () => calls++);
  middleware({ ip: 'one' }, response, () => calls++);
  assert.equal(calls, 1); assert.equal(status, 429);
});
