const db = require('../../models');
const { Op } = require('sequelize');
const { emit } = require('../notifications/service');
const { progress } = require('./checklist');
const { flagDirector } = require('./final-approval');

// Call inside the monitoring mutation transaction, while its project is locked.
async function notify(project, actor, event, type, message, transaction, clearance = false) {
  const accounts = await db.UserAccount.findAll({
    where: { active: true, [Op.or]: [{ id: project.owner_account_id, role_id: 2 }, { role_id: { [Op.in]: type === 'monitoring_awaiting_director' ? [6] : [6, 7] } }] },
    attributes: ['id'], transaction,
  });
  for (const account of accounts) await emit({
    recipient: account.id, actorId: actor?.id,
    key: `monitoring:${project.id}:${event.id}:${account.id}`,
    message, type, applicationType: 'monitoring', applicationId: project.id,
    path: `/project-monitoring/${project.id}${clearance ? '/clearance' : ''}`, transaction,
  });
}
function title(project) {
  const snapshot = typeof project.snapshot === 'string' ? JSON.parse(project.snapshot) : project.snapshot;
  return snapshot.title || 'Untitled research';
}
async function started(project, actor, event, transaction) {
  await notify(project, actor, event, 'monitoring_started', `“${title(project)}” has entered project monitoring. Review the checklist and requirements.`, transaction);
}
async function changed(project, item, before, actor, event, transaction, upload = false) {
  if (!upload && ['status', 'remarks', 'submitted_on', 'returned_on'].every(key => before[key] === item[key])) return;
  const items = await db.MonitoringItem.findAll({ where: { project_id: project.id }, transaction });
  const finished = progress(items).finished;
  const wasFinished = progress(items.map(row => row.id === item.id ? before : row)).finished;
  let type = upload ? 'monitoring_submitted' : 'monitoring_updated';
  const labels = { pending: 'Pending', submitted: 'For review', changes: 'Changes requested', complete: 'Complete', na: 'Not applicable' };
  let message = upload
    ? `A file was submitted for “${item.label}” in “${title(project)}”. CRD review is required.`
    : `“${item.label}” in “${title(project)}” was updated: ${labels[item.status]}.${item.remarks ? ` Remarks: ${item.remarks}` : ''}`;
  if (finished && !wasFinished) {
    type = 'monitoring_awaiting_director';
    message = `The checklist for “${title(project)}” is verified and awaiting final CRD Director approval.`;
    await flagDirector(project, event, actor, transaction);
  } else if (wasFinished && !finished) {
    if (project.final_approved_at || project.legacy_clearance) {
      await db.MonitoringEvent.create({
        project_id: project.id, actor_id: actor.id, actor_name: actor.username,
        action: 'final_approval_invalidated', changes: JSON.stringify({ approver: project.final_approved_by }),
      }, { transaction });
      await project.update({ final_approved_by: null, final_approved_at: null, legacy_clearance: false }, { transaction });
    }
    type = 'monitoring_reopened';
    message += ' Project monitoring has reopened.';
  }
  await notify(project, actor, event, type, message, transaction);
}
async function clearanceSaved(project, actor, event, before, after, transaction) {
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  await notify(project, actor, event, 'monitoring_clearance_saved', `Researcher clearance details for “${title(project)}” have been saved and are available for review and printing.`, transaction, true);
}
async function approved(project, actor, event, transaction) {
  await notify(project, actor, event, 'monitoring_completed', `Monitoring for “${title(project)}” has final approval. The checklist PDF and clearance form are available.`, transaction);
}
module.exports = { started, changed, clearanceSaved, approved };
