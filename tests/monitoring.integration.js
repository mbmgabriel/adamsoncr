// Local-only fixtures; never connects to a hosted API or database.
require('dotenv').config();
const assert=require('node:assert/strict');
const fs=require('fs/promises');
const path=require('path');
if(process.env.DB_DATABASE!=='adamsoncr_local'||!['127.0.0.1','localhost'].includes(process.env.DB_HOST))throw Error('Monitoring integration requires adamsoncr_local on localhost.');
const db=require('../app/models');
const Token=require('../app/services/token/token_service');
const app=require('../app');
const {enroll}=require('../app/services/monitoring/service');
let server,base,project,research,other,checks=0;
const fileRoot=path.resolve(__dirname,'../private_uploads/monitoring');
async function request(account,url,method='GET',body,expected=200){
 const response=await fetch(base+url,{method,headers:{...(body instanceof FormData?{}:{'Content-Type':'application/json'}),...(account?{Authorization:`Bearer ${Token.generateToken(account.id)}`}:{})},...(body?{body:body instanceof FormData?body:JSON.stringify(body)}:{})});
 const json=await response.json();assert.equal(response.status,expected,`${method} ${url}: ${JSON.stringify(json)}`);checks++;return json;
}
async function main(){
 db.sequelize.options.logging=false;await db.sequelize.authenticate();
 server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});base=`http://127.0.0.1:${server.address().port}/api/v1`;
 const accounts={};for(const key of ['local_researcher','local_crd_staff','local_crd_director','local_admin','local_urb_1','local_chair']){accounts[key]=await db.UserAccount.findOne({where:{username:key}});assert(accounts[key],`Missing local fixture ${key}`);}
 const owner=accounts.local_researcher,staff=accounts.local_crd_staff,director=accounts.local_crd_director;
 const profile=await db.User.findOne({where:{user_account_id:owner.id}});
 research=await db.Research.create({title:'MONITORING INTEGRATION - temporary',status_id:2,created_by:profile.id,research_duration:'12 months'});
 await db.sequelize.transaction(async transaction=>{const locked=await db.Research.findByPk(research.id,{transaction,lock:transaction.LOCK.UPDATE});project=await enroll(locked,transaction,owner);assert.equal((await enroll(locked,transaction,owner)).id,project.id);});
 const route=`/monitoring/${project.id}`;
 const notices=()=>db.notifications.findAll({where:{application_type:'monitoring',application_id:project.id},order:[['id','ASC']]});
 let messages=await notices();
 assert(messages.some(n=>n.user_account_id===staff.id&&n.event_type==='monitoring_started'));
 assert(messages.some(n=>n.user_account_id===director.id&&n.event_type==='monitoring_started'));
 assert(!messages.some(n=>n.user_account_id===owner.id));
 const startedCount=messages.length;
 await db.sequelize.transaction(transaction=>enroll(research,transaction,owner));
 assert.equal((await notices()).length,startedCount);

 await request(null,route,'GET',null,401);await request(accounts.local_admin,route);await request(accounts.local_urb_1,route,'GET',null,403);
 other=await db.UserAccount.create({username:`monitor_other_${Date.now()}`,password:'not-a-login-fixture',role_id:2,active:true});
 await request(other,route,'GET',null,403);
 let detail=await request(owner,route);assert.equal(detail.items.length,25);assert.equal(detail.progress.percent,0);
 const item=detail.items.find(i=>i.key==='draft'),record=detail.items.find(i=>i.key==='fund_1');
 const update={status:'complete',remarks:'Verified',submitted_on:'2026-10-27',returned_on:'',revision:item.revision};
 await request(owner,`${route}/items/${item.id}`,'PUT',update,403);
 await request(accounts.local_admin,`${route}/items/${item.id}`,'PUT',update,403);
 await request(staff,`${route}/items/${item.id}`,'PUT',{...update,submitted_on:'2026-02-30'},400);
 await request(staff,`${route}/items/${item.id}`,'PUT',{...update,returned_on:'2026-10-26'},400);
 const upload=(fileName,contents,revision)=>{const data=new FormData();data.append('revision',revision);data.append('file',new Blob([contents],{type:'application/pdf'}),fileName);return data;};
 await request(other,`${route}/items/${item.id}/files`,'POST',upload('test.pdf','%PDF-1.4\nfixture',0),403);
 await request(staff,`${route}/items/${item.id}/files`,'POST',upload('test.pdf','%PDF-1.4\nfixture',0),403);
 await request(owner,`${route}/items/${record.id}/files`,'POST',upload('test.pdf','%PDF-1.4\nfixture',0));
 const processRecord=await db.MonitoringItem.findByPk(record.id);assert.equal(processRecord.status,'submitted');assert.equal(processRecord.revision,1);
 await request(other,`${route}/items/${record.id}/files`,'POST',upload('test.pdf','%PDF-1.4\nfixture',1),403);
 await request(staff,`${route}/items/${record.id}/files`,'POST',upload('test.pdf','%PDF-1.4\nfixture',1),403);
 await request(owner,`${route}/items/${item.id}/files`,'POST',upload('fake.pdf','not a PDF',0),400);
 await request(owner,`${route}/items/${item.id}/files`,'POST',upload('oversize.pdf',new Uint8Array(20*1024*1024+1),0),413);
 await request(owner,`${route}/items/${item.id}/files`,'POST',upload('draft.pdf','%PDF-1.4\nfixture',0));
 detail=await request(director,route);let current=detail.items.find(i=>i.id===item.id);assert.equal(current.status,'submitted');assert.equal(detail.progress.percent,0);assert.equal(current.attachments.length,1);
 await request(staff,`${route}/items/${item.id}`,'PUT',update,409);
 await request(staff,`${route}/items/${item.id}`,'PUT',{...update,revision:current.revision});
 detail=await request(owner,route);assert.equal(detail.progress.percent,4);
 messages=await notices();
 assert(messages.some(n=>n.user_account_id===owner.id&&n.event_type==='monitoring_updated'));
 assert(messages.some(n=>n.user_account_id===director.id&&n.event_type==='monitoring_submitted'));
 assert(!messages.some(n=>n.user_account_id===owner.id&&n.event_type==='monitoring_submitted'));
 assert(messages.every(n=>n.target_path===`/project-monitoring/${project.id}`&&n.read_status===0));
 assert(!messages.some(n=>n.user_account_id===accounts.local_admin.id));
 const inbox=await request(owner,'/notifications?limit=50');
 const ownNotice=inbox.notifications.find(n=>n.application_type==='monitoring'&&n.application_id===project.id);
 assert(ownNotice);await request(owner,`/notifications/${ownNotice.id}/read`,'PATCH',{});
 await request(other,`/notifications/${ownNotice.id}/read`,'PATCH',{},404);
 const noOp=await db.MonitoringItem.findByPk(item.id),countBeforeNoOp=(await notices()).length;
 await request(staff,`${route}/items/${item.id}`,'PUT',{status:noOp.status,remarks:noOp.remarks,submitted_on:noOp.submitted_on,returned_on:noOp.returned_on,revision:noOp.revision});
 assert.equal((await notices()).length,countBeforeNoOp);
 // A rolled-back notification must not survive its checklist transaction.
 const countBeforeRollback=(await notices()).length;
 try { await db.sequelize.transaction(async transaction=>{
   await require('../app/services/monitoring/notifications').started(project,staff,{id:'rollback-test'},transaction);
   throw Error('expected rollback');
 }); } catch(error) { assert.equal(error.message,'expected rollback'); }
 assert.equal((await notices()).length,countBeforeRollback);
 detail=await request(owner,route);

 current=detail.items.find(i=>i.id===item.id);
 assert.equal(current.conditional,false);
 await request(director,`${route}/items/${item.id}`,'PUT',{...update,status:'na',remarks:' ',revision:current.revision},400);
 await request(director,`${route}/items/${item.id}`,'PUT',{...update,status:'na',remarks:'Manuscript review does not apply to this project.',revision:current.revision});
 detail=await request(director,route);current=detail.items.find(i=>i.id===item.id);
 assert.equal(current.status,'na');
 assert.equal(detail.progress.applicable,24);
 assert.equal(detail.progress.excluded,1);
 await request(owner,`${route}/items/${item.id}/files`,'POST',upload('draft-na.pdf','%PDF-1.4',current.revision),403);
 await request(director,`${route}/items/${item.id}`,'PUT',{...update,status:'changes',remarks:'',revision:current.revision},400);
 await request(director,`${route}/items/${item.id}`,'PUT',{...update,status:'changes',remarks:'Please revise the abstract.',returned_on:'2026-10-27',revision:current.revision});
 detail=await request(owner,route);assert.equal(detail.progress.percent,0);current=detail.items.find(i=>i.id===item.id);
 await request(owner,`${route}/items/${item.id}/files`,'POST',upload('draft-v2.pdf','%PDF-1.4\nfixture version 2',current.revision));
 detail=await request(owner,route);current=detail.items.find(i=>i.id===item.id);assert.equal(current.attachments.length,2);assert.equal(current.attachments[0].filename,'draft-v2.pdf');assert.equal(current.returned_on,null);
 await request(accounts.local_admin,`${route}/items/${item.id}/files`,'POST',upload('test.pdf','%PDF-1.4\nfixture',current.revision),403);
 const attachment=current.attachments[0];assert(!Object.hasOwn(attachment,'storage_key'));
 const download=await fetch(base+`${route}/files/${attachment.id}`,{headers:{Authorization:`Bearer ${Token.generateToken(owner.id)}`}});assert.equal(download.status,200);assert.equal(await download.text(),'%PDF-1.4\nfixture version 2');assert.equal(download.headers.get('cache-control'),'private, no-store');checks++;
 await request(other,`${route}/files/${attachment.id}`,'GET',null,403);
 const adminFile=await fetch(base+`${route}/files/${attachment.id}`,{headers:{Authorization:`Bearer ${Token.generateToken(accounts.local_admin.id)}`}});assert.equal(adminFile.status,200);await adminFile.arrayBuffer();checks++;
 const optional=detail.items.find(i=>i.key==='patent');
 await request(director,`${route}/items/${optional.id}`,'PUT',{...update,status:'na',remarks:'Not applicable to this project.',submitted_on:'',revision:optional.revision});
 await request(owner,`${route}/items/${optional.id}/files`,'POST',upload('not-applicable.pdf','%PDF-1.4\nfixture',optional.revision+1),403);
 detail=await request(owner,route);assert.equal(detail.progress.applicable,24);assert.equal(detail.progress.excluded,1);assert(detail.events.some(e=>e.action==='file_submitted'));assert(detail.events.some(e=>e.action==='checklist_updated'));
 const automatic=detail.items.find(i=>i.key==='fund_1');
 await request(staff,`${route}/items/${automatic.id}`,'PUT',{status:'complete',remarks:'Completed today.',submitted_on:'',returned_on:'',revision:automatic.revision});
 const dated=await db.MonitoringItem.findByPk(automatic.id);assert.equal(dated.submitted_on,require('../app/services/monitoring/service').today());
 await request(staff,`${route}/items/${automatic.id}`,'PUT',{status:'complete',remarks:'Updated note.',submitted_on:'',returned_on:'',revision:dated.revision});
 assert.equal((await db.MonitoringItem.findByPk(automatic.id)).submitted_on,dated.submitted_on);
 const XLSX=require('xlsx');const workbook=XLSX.utils.book_new();XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['Expense','Amount'],['Local test',123]]),'Liquidation');
 const excel=XLSX.write(workbook,{type:'buffer',bookType:'xlsx'});
 await request(owner,`${route}/items/${item.id}/files`,'POST',upload('wrong-requirement.xlsx',excel,current.revision),400);
 for(const tranche of [1,2,3]){
  const row=await db.MonitoringItem.findOne({where:{project_id:project.id,key:`liquidation_${tranche}`}});
  await request(owner,`${route}/items/${row.id}/files`,'POST',upload('fake.xlsx','not an Excel file',row.revision),400);
  const bytes=tranche===2?XLSX.write(workbook,{type:'buffer',bookType:'xls'}):excel;
  await request(owner,`${route}/items/${row.id}/files`,'POST',upload(tranche===2?'liquidation.xls':'liquidation.xlsx',bytes,row.revision));
  const file=await db.MonitoringAttachment.findOne({where:{item_id:row.id},order:[['id','DESC']]});
  assert.equal((await db.MonitoringItem.findByPk(row.id)).status,'submitted');
  const fetched=await fetch(base+`${route}/files/${file.id}`,{headers:{Authorization:`Bearer ${Token.generateToken(staff.id)}`}});assert.equal(fetched.status,200);assert.deepEqual(Buffer.from(await fetched.arrayBuffer()),Buffer.from(bytes));checks++;
  await request(other,`${route}/files/${file.id}`,'GET',null,403);
 }
 const summary=await request(owner,'/monitoring');assert(summary.projects.some(p=>p.id===project.id));await request(staff,'/monitoring');assert.equal(await db.MonitoringProject.count({where:{research_id:research.id}}),1);
 // Completion-gated exports and researcher-owned clearance persist independently of office signatures.
 await request(owner,`${route}/export`,'GET',null,409);
 await request(owner,`${route}/clearance`,'GET',null,409);
 await db.MonitoringItem.update({status:'complete'},{where:{project_id:project.id}});
 await db.MonitoringItem.update({status:'pending'},{where:{id:item.id}});
 const finalItem=await db.MonitoringItem.findByPk(item.id);
 await request(director,`${route}/items/${item.id}`,'PUT',{...update,revision:finalItem.revision});
 messages=await notices();
 assert(messages.some(n=>n.user_account_id===owner.id&&n.event_type==='monitoring_completed'));
 assert(messages.some(n=>n.user_account_id===staff.id&&n.event_type==='monitoring_completed'));

 const exported=await request(owner,`${route}/export`);assert.equal(exported.items.length,25);assert.equal(exported.progress.finished,true);
 await request(other,`${route}/export`,'GET',null,403);
 await request(accounts.local_admin,`${route}/export`);
 await request(accounts.local_admin,`${route}/clearance`);
 const approvedProfiles=await db.User.findAll({where:{user_account_id:[staff.id,director.id,accounts.local_chair.id]}});
 const approvalRows=approvedProfiles.map(person=>({
   research_id:research.id,form_type_id:1,endorsement_rep_id:person.id,
   status_id:person.user_account_id===staff.id?6:person.user_account_id===director.id?2:4,
 }));
 await db.Endorsements.bulkCreate(approvalRows);
 const approvalName=account=>approvedProfiles.find(person=>person.user_account_id===account.id);
 const nameFor=account=>{const person=approvalName(account);return [person.first_name,person.middle_name,person.last_name].map(part=>part?.trim()).filter(Boolean).join(' ');};
 const expectedApprovers={staff:nameFor(staff),director:nameFor(director)};
 let clearance=await request(owner,`${route}/clearance`);assert.equal(clearance.clearance.saved,false);
 assert.deepEqual(clearance.clearance.approvers,expectedApprovers);
 await request(owner,`${route}/clearance/export`,'GET',null,409);
 const form={...clearance.clearance.form,date_completed:'2026-10-27',college_department:'Science / Biology',faculty_researchers:['Local Researcher',''],revision:0};
 await request(staff,`${route}/clearance`,'PUT',form,403);
 await request(accounts.local_admin,`${route}/clearance`,'PUT',form,403);
 await request(other,`${route}/clearance`,'PUT',form,403);
 await request(owner,`${route}/clearance`,'PUT',{...form,date_completed:'2026-02-30'},400);
 await request(owner,`${route}/clearance`,'PUT',{...form,faculty_researchers:['','']},400);
 await request(owner,`${route}/clearance`,'PUT',{...form,office_signature:'forged'},400);
 clearance=await request(owner,`${route}/clearance`,'PUT',form);assert.equal(clearance.clearance.revision,1);
 messages=await notices();
 assert(messages.some(n=>n.user_account_id===director.id&&n.event_type==='monitoring_clearance_saved'&&n.target_path===`/project-monitoring/${project.id}/clearance`));
 const clearanceCount=messages.length;
 await request(owner,`${route}/clearance`,'PUT',{...form,revision:1});
 assert.equal((await notices()).length,clearanceCount);

 await request(owner,`${route}/clearance`,'PUT',form,409);
 const adminClearance=await request(accounts.local_admin,`${route}/clearance/export`);
 assert.deepEqual(adminClearance.clearance.approvers,expectedApprovers);
 const saved=await request(director,`${route}/clearance/export`);assert.equal(saved.clearance.form.faculty_researchers[0],'Local Researcher');assert.equal(saved.clearance.form.date_completed,'2026-10-27');
 await request(other,`${route}/clearance/export`,'GET',null,403);
 const reopened=await db.MonitoringItem.findByPk(item.id);
 await request(staff,`${route}/items/${item.id}`,'PUT',{...update,status:'pending',revision:reopened.revision});
 await request(owner,`${route}/export`,'GET',null,409);
 await request(owner,`${route}/clearance/export`,'GET',null,409);
 await request(owner,`${route}/clearance`,'PUT',{...form,revision:1},409);
 assert.equal(await db.MonitoringClearance.count({where:{project_id:project.id}}),1);
 assert((await notices()).some(n=>n.user_account_id===owner.id&&n.event_type==='monitoring_reopened'));

 const history=await request(owner,route);assert(history.events.some(e=>e.action==='clearance_saved'));
 const staffProfile=await db.User.findOne({where:{user_account_id:staff.id}});
 const expectedName=[staffProfile.first_name,staffProfile.middle_name,staffProfile.last_name].filter(value=>value?.trim()).map(value=>value.trim()).join(' ');
 const staffEvent=history.events.find(e=>e.actor_id===staff.id);
 assert.equal(staffEvent.actor_display_name,expectedName);assert.equal(staffEvent.actor_role,'CRD Staff');
 assert.equal(history.events.find(e=>e.actor_id===director.id).actor_role,'CRD Director');
 assert.equal(history.events.find(e=>e.actor_id===owner.id).actor_role,'Researcher');
 console.log(`PASS: monitoring integration (${checks} HTTP checks): role and ownership restrictions, enrollment idempotency, checklist dates, concurrency, private downloads, file signatures and versions, review progress, applicability, history, and persisted list.`);
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
 try{if(project){await db.notifications.destroy({where:{application_type:'monitoring',application_id:project.id},force:true});const items=await db.MonitoringItem.findAll({where:{project_id:project.id}});const ids=items.map(i=>i.id);const files=ids.length?await db.MonitoringAttachment.findAll({where:{item_id:ids}}):[];for(const file of files)await fs.unlink(path.join(fileRoot,file.storage_key)).catch(()=>{});if(ids.length)await db.MonitoringAttachment.destroy({where:{item_id:ids},force:true});await db.MonitoringClearance.destroy({where:{project_id:project.id},force:true});await db.MonitoringEvent.destroy({where:{project_id:project.id},force:true});await db.MonitoringItem.destroy({where:{project_id:project.id},force:true});await project.destroy({force:true});}if(research){await db.Endorsements.destroy({where:{research_id:research.id,form_type_id:1},force:true});await research.destroy({force:true});}if(other)await other.destroy({force:true});}catch(e){console.error('Fixture cleanup failed:',e.message);process.exitCode=1;}
 if(server)await new Promise(resolve=>server.close(resolve));await db.sequelize.close();
});
