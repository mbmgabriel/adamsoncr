const db = require('../../models');
const { progress } = require('./checklist');
const { emit } = require('../notifications/service');

function projectProgress(items, project) {
  const checklist = progress(items);
  const finished = checklist.finished && Boolean(project.final_approved_at || project.legacy_clearance);
  return {
    ...checklist,
    finished,
    percent: finished ? 100 : Math.min(99, checklist.percent),
    awaiting_director: checklist.finished && !finished,
  };
}

async function activeDirector(id, transaction) {
  return db.UserAccount.findOne({ where: { id, active: true, role_id: 7 }, attributes: ['id'], transaction });
}

async function assignedDirector(project, transaction) {
  const activeDirectors = await db.UserAccount.findAll({
    where: { active: true, role_id: 7 }, attributes: ['id'], limit: 2, transaction,
  });
  if (activeDirectors.length < 2) return activeDirectors[0] || null;

  if (project.director_account_id) return activeDirector(project.director_account_id, transaction);
  const endorsements = await db.Endorsements.findAll({
    where: { research_id: project.research_id, form_type_id: 1, status_id: 2 },
    include: [{ model: db.User, required: true, include: [{
      model: db.UserAccount, required: true, where: { role_id: 7, active: true }, attributes: ['id'],
    }] }],
    transaction,
  });
  const directors = new Set(endorsements.map(row => row.User.UserAccount.id));
  return directors.size === 1 ? { id: [...directors][0] } : null;
}

async function flagDirector(project, event, actor, transaction) {
  const director = await assignedDirector(project, transaction);
  if (!director) return;
  const { title } = JSON.parse(project.snapshot);
  await emit({
    recipient: director.id,
    actorId: Number(actor.id) === Number(director.id) ? null : actor.id,
    key: `monitoring:final:${project.id}:${event.id}:${director.id}`,
    message: `“${title}” (${project.research_code || 'Research #' + project.research_id}) is awaiting final monitoring approval.`,
    type: 'monitoring_awaiting_director',
    applicationType: 'monitoring',
    applicationId: project.id,
    path: `/project-monitoring/${project.id}#final-approval`,
    transaction,
  });
}

module.exports = { projectProgress, activeDirector, assignedDirector, flagDirector };
