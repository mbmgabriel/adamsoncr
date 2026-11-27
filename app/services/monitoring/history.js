const db = require('../../models');
const roles = { 1: 'Administrator', 2: 'Researcher', 3: 'Research Coordinator', 4: 'Department Chairperson', 5: 'College Dean', 6: 'CRD Staff', 7: 'CRD Director', 8: 'URB Reviewer' };

// Resolve existing events in one query; never expose account credentials or usernames.
async function historyActors(events) {
  const ids = [...new Set(events.map(event => event.actor_id).filter(Boolean))];
  const accounts = ids.length ? await db.UserAccount.findAll({
    where: { id: ids }, attributes: ['id', 'role_id'],
    include: [{ model: db.User, attributes: ['first_name', 'middle_name', 'last_name'] }],
  }) : [];
  const actors = new Map(accounts.map(account => [Number(account.id), account]));
  return events.map(event => {
    const account = actors.get(Number(event.actor_id));
    const profile = account?.User;
    const name = [profile?.first_name, profile?.middle_name, profile?.last_name].filter(value => value?.trim()).map(value => value.trim()).join(' ');
    return { ...event.toJSON(), actor_display_name: name || (event.actor_id ? 'Unavailable user' : 'System'), actor_role: roles[Number(account?.role_id)] || '' };
  });
}
module.exports = { historyActors };
