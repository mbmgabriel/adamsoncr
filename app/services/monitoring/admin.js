const db = require('../../models');
const { projectProgress } = require('./final-approval');
async function rows(query = {}) {
  const [projects, research, profiles, items] = await Promise.all([
    db.MonitoringProject.findAll({order:[['id','DESC']]}),
    db.Research.findAll({where:{status_id:2},attributes:['id']}),
    db.User.findAll({attributes:['user_account_id','dept_id'],include:[{model:db.Departments}]}),
    db.MonitoringItem.findAll(),
  ]);
  const approved = new Set(research.map(r=>r.id));
  const owners = new Map(profiles.map(p=>[p.user_account_id,p]));
  const grouped = new Map();
  for (const item of items) { if(!grouped.has(item.project_id)) grouped.set(item.project_id,[]); grouped.get(item.project_id).push(item); }
  const result = projects.filter(p=>approved.has(p.research_id)).map(project=>{
    const snapshot=JSON.parse(project.snapshot), owner=owners.get(project.owner_account_id);
    const value=projectProgress(grouped.get(project.id)||[],project);
    return {id:project.id,research_id:project.research_id,research_code:project.research_code,title:snapshot.title,
      applicant:snapshot.researchers.join(', '),college:snapshot.college,department:snapshot.department,
      college_id:owner?.Department?.college_id||null,department_id:owner?.dept_id||null,
      progress:value,status:value.finished?'complete':value.awaiting_director?'awaiting_director':'in_progress',created_at:project.created_at};
  });
  return result.filter(row=>(!query.q || [row.title,row.applicant,row.college,row.department,row.research_code,`Research #${row.research_id}`].join(' ').toLowerCase().includes(String(query.q).trim().toLowerCase()))
    && (!query.college_id || String(row.college_id)===String(query.college_id))
    && (!query.department_id || String(row.department_id)===String(query.department_id))
    && (!query.status || row.status===query.status || query.status==='awaiting_review'&&row.progress.submitted>0 || query.status==='changes_requested'&&row.progress.changes>0));
}
async function summary() {
  const projects=await rows();
  return {total:projects.length,in_progress:projects.filter(p=>!p.progress.finished).length,
    completed:projects.filter(p=>p.progress.finished).length,awaiting_review:projects.reduce((sum,p)=>sum+p.progress.submitted,0)};
}
module.exports={rows,summary};
