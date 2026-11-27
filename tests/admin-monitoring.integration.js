require('dotenv').config();
const assert=require('node:assert/strict');
if(process.env.DB_DATABASE!=='adamsoncr_local'||!['localhost','127.0.0.1'].includes(process.env.DB_HOST))throw Error('Local fixtures only.');
const db=require('../app/models'),app=require('../app'),Token=require('../app/services/token/token_service');
const {enroll}=require('../app/services/monitoring/service');
const cleanup=require('./helpers/monitoring-fixtures');
let server,base;const researchIds=[];
async function get(account,path,status=200){const res=await fetch(base+path,{headers:account?{Authorization:`Bearer ${Token.generateToken(account.id)}`}:{}});const data=res.headers.get('content-type')?.includes('json')?await res.json():await res.text();assert.equal(res.status,status,JSON.stringify(data));return data;}
async function main(){
 db.sequelize.options.logging=false;
 const admin=await db.UserAccount.findOne({where:{username:'local_admin'}}),owner=await db.UserAccount.findOne({where:{username:'local_researcher'}}),staff=await db.UserAccount.findOne({where:{username:'local_crd_staff'}});
 assert(admin&&owner&&staff);const profile=await db.User.findOne({where:{user_account_id:owner.id}}),dept=await db.Departments.findByPk(profile.dept_id);
 server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});base=`http://127.0.0.1:${server.address().port}/api/v1`;
 const prefix=`ADMIN-MONITOR-${Date.now()}`;
 for(let index=0;index<8;index++){
  const research=await db.Research.create({title:`${prefix} ${index}`,status_id:2,created_by:profile.id});researchIds.push(research.id);
  const project=await db.sequelize.transaction(transaction=>enroll(research,transaction,owner));
  if(index<2)await db.MonitoringItem.update({status:'complete'},{where:{project_id:project.id}});
  else if(index===2)await db.MonitoringItem.update({status:'submitted'},{where:{project_id:project.id,key:'draft'}});
 }
 await get(null,'/admin/monitoring',401);await get(owner,'/admin/monitoring',403);await get(staff,'/admin/monitoring/export',403);
 const before=await db.MonitoringEvent.count();
 let page=await get(admin,`/admin/monitoring?q=${prefix}`);assert.equal(page.rows.length,6);assert.equal(page.total,8);assert.equal(page.pageSize,6);
 const next=await get(admin,`/admin/monitoring?q=${prefix}&page=2`);assert.equal(next.rows.length,2);assert(!next.rows.some(row=>page.rows.some(first=>first.id===row.id)));
 const completed=await get(admin,`/admin/monitoring?q=${prefix}&status=complete`);assert.equal(completed.total,2);assert(completed.rows.every(row=>row.progress.percent===100));
 assert.equal((await get(admin,`/admin/monitoring?q=${prefix}&status=awaiting_review`)).total,1);
 assert.equal((await get(admin,`/admin/monitoring?q=${prefix}&college_id=${dept.college_id}&department_id=${dept.id}`)).total,8);
 assert.equal((await get(admin,`/admin/monitoring?q=${prefix}&department_id=99999999`)).total,0);
 const csv=await get(admin,`/admin/monitoring/export?q=${prefix}&status=complete`);assert.equal(csv.trim().split('\r\n').length,3);assert(csv.includes('completion_percent'));
 const overview=await get(admin,'/admin/overview');assert(overview.monitoring.total>=8);assert(overview.monitoring.completed>=2);assert(overview.monitoring.awaiting_review>=1);
 const applications=await get(admin,`/admin/applications?q=${prefix}`);assert.equal(applications.total,8);assert(applications.rows.every(row=>row.monitoring_id));
 assert.equal(await db.MonitoringEvent.count(),before);
 console.log('PASS: admin monitoring pagination, filters, CSV, counters, application links, authorization, and read-only requests.');
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
 for(const id of researchIds){await cleanup(id);await db.Research.destroy({where:{id},force:true});}
 if(server)await new Promise(resolve=>server.close(resolve));await db.sequelize.close();
});
