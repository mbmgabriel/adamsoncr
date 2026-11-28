const test = require('node:test');
const assert = require('node:assert/strict');
const { proposalApprovedMessage, notificationMessage } = require('../app/services/notifications/presentation');

test('proposal approval messages use approved wording', () => {
  assert.equal(proposalApprovedMessage('A study'), 'Your research proposal “A study” has been approved!');
});
test('legacy proposal completion notifications display as approved', () => {
  const row = { application_type: 'research', event_type: 'completed', notification: 'Your research “A study” has been completed.' };
  assert.equal(notificationMessage(row), 'Your research proposal “A study” has been approved!');
  assert.equal(row.notification, 'Your research “A study” has been completed.');
});
test('monitoring and other notification events retain their own wording', () => {
  for (const [application_type, event_type] of [['monitoring', 'completed'], ['research', 'assigned'], ['assistance', 'decision']]) {
    const row = { application_type, event_type, notification: 'Your research “A study” has been completed.' };
    assert.equal(notificationMessage(row), row.notification);
  }
  const row = { application_type: 'research', event_type: 'completed', notification: proposalApprovedMessage('A study') };
  assert.equal(notificationMessage(row), row.notification);
});
