const proposalApprovedMessage = title => `Your research proposal “${title}” has been approved!`;

function notificationMessage(row) {
  if (row.application_type === 'research' && row.event_type === 'completed') {
    const legacy = /^Your research “([\s\S]*)” has been completed\.$/.exec(row.notification || '');
    if (legacy) return proposalApprovedMessage(legacy[1]);
  }
  return row.notification;
}

module.exports = { proposalApprovedMessage, notificationMessage };
