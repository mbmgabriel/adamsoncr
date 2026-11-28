const { REVIEW_SECTION_KEYS } = require('../app/services/research/review-checklist');
// Explicitly local-only: npm run test:notifications:local
require('dotenv').config();
const assert = require('node:assert/strict');
const db = require('../app/models');
const TokenService = require('../app/services/token/token_service');
const { researchEvent, formEvent } = require('../app/services/notifications/service');
let server;
const accounts = [], profiles = [], applications = [], extras = [];
let department;
let checks = 0;
async function main() {
  if (process.env.DB_DATABASE !== 'adamsoncr_local' || !['localhost', '127.0.0.1'].includes(process.env.DB_HOST)) throw new Error('Local database required.');
  db.sequelize.options.logging = false;
  const app = require('../app');
  server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function request(account, path, method = 'GET', body, expected = 200) {
    const response = await fetch(base + path, { method, headers: { ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(account ? { Authorization: `Bearer ${TokenService.generateToken(account.id)}` } : {}) },
      ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }) });
    const data = await response.json();
    assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(data)}`);
    checks++;
    return data;
  }
  department = await db.Departments.create({ dept_name: `Notification tests ${Date.now()}` });
  // An account without a profile ensures profile IDs cannot be assumed to equal account IDs.
  accounts.push(await db.UserAccount.create({ username: `notification-gap-${Date.now()}`, role_id: 2 }));
  const users = {};
  for (const [name, role] of [['owner', 2], ['coordinator', 3], ['chair', 4], ['dean', 5], ['staff', 6], ['director', 7], ['urb1', 8], ['urb2', 8], ['stranger', 2]]) {
    const account = await db.UserAccount.create({ username: `notification-${name}-${Date.now()}`, role_id: role });
    accounts.push(account);
    const profile = await db.User.create({ user_account_id: account.id, dept_id: department.id, first_name: 'Notification', last_name: name });
    profiles.push(profile);
    users[name] = { account, profile };
  }
  const { owner, coordinator, chair, dean, staff, director, urb1, urb2, stranger } = users;
  assert.notEqual(director.account.id, director.profile.id);
  const list = (user, query = '') => request(user.account, `/notifications${query}`);
  const count = (user, type, id) => db.notifications.count({ where: { user_account_id: user.account.id, application_type: type, application_id: id } });
  await request(null, '/notifications', 'GET', undefined, 401);
  await request(owner.account, '/notifications?cursor=broken', 'GET', undefined, 400);
  await request(owner.account, '/notifications?limit=999', 'GET', undefined, 400);
  const body = { title: 'Notification integration proposal', category: '1', purpose_id: 1, research_investigators: [], budget_breakdowns: [] };
  const research = (await request(owner.account, '/research/full/create', 'POST', body, 201)).Research;
  applications.push(['research', research.id]);
  const path = `/research/${research.id}`;
  assert.equal(await count(coordinator, 'research', research.id), 1);
  for (const user of [owner, chair, dean, staff, director, urb1, stranger]) assert.equal(await count(user, 'research', research.id), 0);
  await request(stranger.account, `/research/${research.id}`, 'GET', undefined, 404);
  await request(stranger.account, `/endorsements/research/${research.id}`, 'GET', undefined, 404);
  const comments = await request(owner.account, `/endorsements/research/${research.id}`);
  assert.ok(comments.Endorsements.every(row => Number(row.form_type_id) === 1));
  await request(coordinator.account, `${path}/review`, 'PUT', { action: 'endorse' }, 400);
  await request(coordinator.account, `/endorsements/status/${research.id}/1`, 'PUT', { status_id: 6 }, 400);
  // Failed notification insertion must roll back the actual endorsement.
  const createNotification = db.notifications.create;
  db.notifications.create = async () => { throw new Error('Injected notification failure'); };
  try { await request(coordinator.account, `${path}/review`, 'PUT', { action: 'endorse', reviewed_sections: REVIEW_SECTION_KEYS }, 500); }
  finally { db.notifications.create = createNotification; }
  assert.equal((await db.Endorsements.findOne({ where: { research_id: research.id, form_type_id: 1, endorsement_rep_id: coordinator.profile.id } })).status_id, 4);
  await request(coordinator.account, `${path}/review`, 'PUT', { action: 'request_revision', remarks: 'Clarify methods.' });
  assert.equal(await count(owner, 'research', research.id), 1);
  const backfillResearch = () => db.sequelize.transaction(async transaction => {
    const row = await db.Research.findByPk(research.id, { transaction, lock: transaction.LOCK.UPDATE });
    await researchEvent(row, 'backfill', null, transaction);
  });
  await backfillResearch(); await backfillResearch();
  assert.equal(await count(owner, 'research', research.id), 1);
  await request(owner.account, `${path}/resubmit`, 'PUT', body);
  assert.equal(await count(coordinator, 'research', research.id), 2);
  await request(coordinator.account, `${path}/review`, 'PUT', { action: 'endorse', reviewed_sections: REVIEW_SECTION_KEYS });
  assert.equal(await count(chair, 'research', research.id), 1);
  await request(chair.account, `${path}/review`, 'PUT', { action: 'endorse', reviewed_sections: REVIEW_SECTION_KEYS });
  assert.equal(await count(dean, 'research', research.id), 1);
  await request(dean.account, `${path}/review`, 'PUT', { action: 'endorse', reviewed_sections: REVIEW_SECTION_KEYS });
  assert.equal(await count(staff, 'research', research.id), 1);
  const ids = [urb1.profile.id, urb2.profile.id];
  await request(staff.account, `${path}/urb-members`, 'PUT', { member_ids: ids });
  for (const user of [urb1, urb2]) assert.equal(await count(user, 'research', research.id), 1);
  const beforeAssignmentRepeat = await count(owner, 'research', research.id);
  await request(staff.account, `${path}/urb-members`, 'PUT', { member_ids: ids });
  assert.equal(await count(owner, 'research', research.id), beforeAssignmentRepeat);
  await request(urb1.account, `${path}/review`, 'PUT', { action: 'approve_urb', reviewed_sections: REVIEW_SECTION_KEYS });
  assert.equal(await count(director, 'research', research.id), 0);
  await request(urb2.account, `${path}/review`, 'PUT', { action: 'request_revision', remarks: 'Minor spelling edits.' });
  const previousUrb = await count(urb1, 'research', research.id);
  await request(owner.account, `${path}/resubmit`, 'PUT', body);
  assert.equal(await count(urb1, 'research', research.id), previousUrb + 1);
  for (const user of [urb1, urb2]) await request(user.account, `${path}/review`, 'PUT', { action: 'approve_urb', reviewed_sections: REVIEW_SECTION_KEYS });
  assert.equal(await count(director, 'research', research.id), 1);
  await request(director.account, `${path}/complete`, 'PUT', {});
  const approvalNotification = (await list(owner)).notifications.find(row => row.event_type === 'completed');
  assert.equal(approvalNotification.notification, `Your research proposal “${body.title}” has been approved!`);
  // Existing stored completion notifications receive the proposal wording at read time.
  await db.notifications.update({ notification: `Your research “${body.title}” has been completed.` }, { where: { id: approvalNotification.id } });
  assert.equal((await list(owner)).notifications.find(row => row.id === approvalNotification.id).notification, approvalNotification.notification);
  await backfillResearch();

  const assistanceRoute = '/request-assistance-forms';
  const noAttachment = (await request(owner.account, `${assistanceRoute}/create`, 'POST', {
    research_paper_title: 'Assistance without an attachment',
    attachment_name: 'Injected filename.pdf',
  }, 201)).RequestAssistanceForms;
  applications.push(['assistance', noAttachment.id]);
  assert.equal(noAttachment.attachment_name, undefined);
  await request(owner.account, `${assistanceRoute}/${noAttachment.id}/attachment`, 'GET', undefined, 404);

  const attachmentBody = content => {
    const data = new FormData();
    data.append('application', JSON.stringify({ research_paper_title: 'Assistance with an attachment' }));
    data.append('attachment', new Blob([content], { type: 'application/pdf' }), 'conference-proof.pdf');
    return data;
  };
  await request(owner.account, `${assistanceRoute}/create`, 'POST', attachmentBody('invalid'), 400);
  const pdf = '%PDF-1.4\nLocal assistance attachment fixture';
  const withAttachment = (await request(owner.account, `${assistanceRoute}/create`, 'POST', attachmentBody(pdf), 201)).RequestAssistanceForms;
  applications.push(['assistance', withAttachment.id]);
  assert.equal(withAttachment.attachment_name, 'conference-proof.pdf');
  assert.equal(withAttachment.attachment_data, undefined);
  const ownerHistory = await request(owner.account, `${assistanceRoute}/user`);
  const ownerEntry = ownerHistory.RequestAssistanceForms.find(row => row.id === withAttachment.id);
  assert.equal(ownerEntry.Submitter.account_id, owner.account.id);
  assert.ok(ownerEntry.Submitter.name);
  assert.equal(ownerEntry.Submitter.password, undefined);
  assert.equal(ownerEntry.Submitter.token, undefined);
  assert.equal(ownerEntry.attachment_name, 'conference-proof.pdf');
  assert.equal(ownerEntry.attachment_data, undefined);
  const review = await request(director.account, `${assistanceRoute}/all`);
  const reviewEntry = review.RequestAssistanceForms.find(row => row.id === withAttachment.id);
  assert.deepEqual(reviewEntry.Submitter, ownerEntry.Submitter);
  assert.equal(reviewEntry.attachment_name, 'conference-proof.pdf');
  assert.equal(reviewEntry.attachment_data, undefined);
  const attachmentPath = `${assistanceRoute}/${withAttachment.id}/attachment`;
  await request(null, attachmentPath, 'GET', undefined, 401);
  await request(stranger.account, attachmentPath, 'GET', undefined, 404);
  await request(staff.account, attachmentPath, 'GET', undefined, 404);
  for (const account of [owner.account, director.account]) {
    const response = await fetch(base + attachmentPath, {
      headers: { Authorization: `Bearer ${TokenService.generateToken(account.id)}` },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.match(response.headers.get('content-disposition'), /attachment.*conference-proof\.pdf/);
    assert.equal(await response.text(), pdf);
    checks++;
  }

  const proofTypes = await db.SAssistanceFormProofs.findAll({ limit: 2 });
  assert.equal(proofTypes.length, 2);
  const perProofBody = new FormData();
  perProofBody.append('application', JSON.stringify({
    research_paper_title: 'One file per proof',
    CAssistanceFormProofs: proofTypes.map(proof => ({ proof_id: proof.id, is_active: 1 })),
  }));
  for (const proof of proofTypes) {
    perProofBody.append(`proof_attachment_${proof.id}`, new Blob([pdf + proof.id]), `proof-${proof.id}.pdf`);
  }
  const perProofForm = (await request(owner.account, `${assistanceRoute}/create`, 'POST', perProofBody, 201)).RequestAssistanceForms;
  applications.push(['assistance', perProofForm.id]);
  const perProofReview = (await request(director.account, `${assistanceRoute}/${perProofForm.id}`)).RequestAssistanceForms[0];
  for (const proof of proofTypes) {
    const entry = perProofReview.CAssistanceFormProofs.find(row => row.proof_id === proof.id);
    assert.equal(entry.attachment_name, `proof-${proof.id}.pdf`);
    assert.equal(entry.attachment_data, undefined);
    const filePath = `${assistanceRoute}/${perProofForm.id}/proofs/${proof.id}/attachment`;
    await request(stranger.account, filePath, 'GET', undefined, 404);
    for (const account of [owner.account, director.account]) {
      const response = await fetch(base + filePath, { headers: { Authorization: `Bearer ${TokenService.generateToken(account.id)}` } });
      assert.equal(response.status, 200);
      assert.equal(await response.text(), pdf + proof.id);
      checks++;
    }
  }
  const uncheckedBody = new FormData();
  uncheckedBody.append('application', JSON.stringify({ research_paper_title: 'Unchecked proof upload' }));
  uncheckedBody.append(`proof_attachment_${proofTypes[0].id}`, new Blob([pdf]), 'unchecked.pdf');
  await request(owner.account, `${assistanceRoute}/create`, 'POST', uncheckedBody, 400);

  const categories = await db.SIncentiveTypes.findAll({ limit: 2 });
  assert.equal(categories.length, 2);
  const info = await db.SAttachmentInfos.findOne();
  const peer = await db.SPeerReviewProof.findOne();
  const itemKeys = [`type_${categories[0].id}`, `type_${categories[1].id}`, `info_${info.id}`, `peer_${peer.id}`];
  const incentiveData = new FormData();
  incentiveData.append('application', JSON.stringify({ title_of_work: 'Multiple incentive categories',
    incentive_type_ids: categories.map(row => row.id), peer_review_proof_id: peer.id,
    CAttachmentInfos: [{ info_id: info.id, is_active: 1 }],
  }));
  for (const key of itemKeys) incentiveData.append(`item_${key}`, new Blob([pdf + key]), `${key}.pdf`);
  const incentive = (await request(owner.account, '/incentive-forms/create', 'POST', incentiveData, 201)).IncentiveForms;
  applications.push(['incentive', incentive.id]);
  const incentiveReview = (await request(director.account, `/incentive-forms/${incentive.id}`)).IncentiveForms[0];
  assert.deepEqual(incentiveReview.incentive_type_ids, categories.map(row => row.id));
  assert.equal(incentiveReview.IncentiveFiles.length, itemKeys.length);
  for (const key of itemKeys) {
    assert.equal(incentiveReview.IncentiveFiles.find(file => file.item_key === key).attachment_data, undefined);
    const route = `/incentive-forms/${incentive.id}/files/${key}`;
    await request(stranger.account, route, 'GET', undefined, 404);
    for (const account of [owner.account, director.account]) {
      const response = await fetch(base + route, { headers: { Authorization: `Bearer ${TokenService.generateToken(account.id)}` } });
      assert.equal(response.status, 200);
      assert.equal(await response.text(), pdf + key);
      checks++;
    }
  }
  const uncheckedIncentive = new FormData();
  uncheckedIncentive.append('application', JSON.stringify({ incentive_type_ids: [categories[0].id] }));
  uncheckedIncentive.append(`item_type_${categories[1].id}`, new Blob([pdf]), 'unchecked.pdf');
  await request(owner.account, '/incentive-forms/create', 'POST', uncheckedIncentive, 400);

  const XLSX = require('xlsx');
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Expense', 'Amount'], ['Travel', 100]]), 'Budget');
  const docx = XLSX.CFB.utils.cfb_new();
  XLSX.CFB.utils.cfb_add(docx, 'word/document.xml', Buffer.from('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>'));
  XLSX.CFB.utils.cfb_add(docx, '[Content_Types].xml', Buffer.from('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'));
  const doc = XLSX.CFB.utils.cfb_new();
  XLSX.CFB.utils.cfb_add(doc, 'WordDocument', Buffer.from([0xec, 0xa5, ...Array(62).fill(0)]));
  const officeFiles = [
    ['xlsx', XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })],
    ['xls', XLSX.write(workbook, { type: 'buffer', bookType: 'biff8' })],
    ['docx', XLSX.CFB.write(docx, { type: 'buffer', fileType: 'zip' })],
    ['doc', XLSX.CFB.write(doc, { type: 'buffer', fileType: 'cfb' })],
  ];
  for (const [extension, content] of officeFiles) {
    for (const type of ['assistance', 'incentive']) {
      const route = type === 'assistance' ? assistanceRoute : '/incentive-forms';
      const field = type === 'assistance' ? `proof_attachment_${proofTypes[0].id}` : `item_type_${categories[0].id}`;
      const payload = type === 'assistance'
        ? { CAssistanceFormProofs: [{ proof_id: proofTypes[0].id, is_active: 1 }] }
        : { incentive_type_ids: [categories[0].id] };
      const makeBody = bytes => {
        const data = new FormData();
        data.append('application', JSON.stringify(payload));
        data.append(field, new Blob([bytes]), `support.${extension}`);
        return data;
      };
      await request(owner.account, `${route}/create`, 'POST', makeBody('invalid office file'), 400);
      const model = type === 'assistance' ? 'RequestAssistanceForms' : 'IncentiveForms';
      const form = (await request(owner.account, `${route}/create`, 'POST', makeBody(content), 201))[model];
      applications.push([type, form.id]);
      const filePath = type === 'assistance' ? `${route}/${form.id}/proofs/${proofTypes[0].id}/attachment` : `${route}/${form.id}/files/type_${categories[0].id}`;
      const response = await fetch(base + filePath, { headers: { Authorization: `Bearer ${TokenService.generateToken(director.account.id)}` } });
      assert.equal(response.status, 200);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), Buffer.from(content));
      assert.match(response.headers.get('content-disposition'), new RegExp(`support\\.${extension}`));
      checks++;
    }
  }

  for (const [type, route, titleField] of [['assistance', 'request-assistance-forms', 'research_paper_title'], ['incentive', 'incentive-forms', 'title_of_work']]) {
    const model = type === 'assistance' ? db.RequestAssistanceForms : db.IncentiveForms;
    const key = type === 'assistance' ? 'RequestAssistanceForms' : 'IncentiveForms';
    const form = (await request(owner.account, `/${route}/create`, 'POST', { [titleField]: 'Notification integration request' }, 201))[key];
    applications.push([type, form.id]);
    assert.equal(await count(director, type, form.id), 1);
    assert.equal(await count(owner, type, form.id), 0);
    assert.ok((await request(director.account, `/${route}/all`))[key].some(row => row.id === form.id));
    await request(stranger.account, `/${route}/${form.id}`, 'GET', undefined, 404);
    await request(stranger.account, `/${route}/all`, 'GET', undefined, 403);
    const formType = type === 'assistance' ? 2 : 3;
    await request(stranger.account, `/endorsements/status/${form.id}/${formType}`, 'PUT', { status_id: 10, approved_amount: 2500.50 }, 403);
    for (const value of [undefined, null, '', 0, -1, '1.001', 'invalid']) {
      await request(director.account, `/endorsements/status/${form.id}/${formType}`, 'PUT', { status_id: 10, approved_amount: value }, 400);
    }
    await request(director.account, `/endorsements/status/${form.id}/${formType}`, 'PUT', { status_id: 10, approved_amount: 2500.50, remarks: 'Approved for support.' });
    assert.equal(await count(owner, type, form.id), 1);
    assert.equal(Number((await request(owner.account, `/${route}/user`))[key].find(row => row.id === form.id).approved_amount), 2500.50);
    await request(director.account, `/endorsements/status/${form.id}/${formType}`, 'PUT', { status_id: 10, approved_amount: 2500.50, remarks: 'Approved for support.' });
    assert.equal(await count(owner, type, form.id), 1);
    await request(director.account, `/endorsements/status/${form.id}/${formType}`, 'PUT', { status_id: 10, approved_amount: 2500.50, remarks: 'Updated remarks.' });
    assert.equal(await count(owner, type, form.id), 2);
    await request(director.account, `/endorsements/status/${form.id}/${formType}`, 'PUT', { status_id: 11 }, 409);
    await db.sequelize.transaction(async transaction => {
      const row = await model.findByPk(form.id, { transaction, lock: transaction.LOCK.UPDATE });
      await formEvent(type, row, 'backfill', null, transaction);
    });
    assert.equal(await count(director, type, form.id), 1);
  }
  await request(null, '/dashboard/analytics', 'GET', undefined, 401);
  await request(director.account, '/dashboard/analytics?period=month&month=2026-13', 'GET', undefined, 400);
  await request(director.account, '/dashboard/analytics?period=range&from=2026-12-01&to=2026-11-01', 'GET', undefined, 400);
  const monthly = await request(director.account, '/dashboard/analytics?period=month&month=2026-11');
  assert.equal(monthly.period.label, 'November 2026');
  assert.ok(monthly.charts.published.every(row => row.name === 'Nov 2026'));
  assert.ok(monthly.charts.presented.every(row => row.name === 'Nov 2026'));
  const quarterly = await request(director.account, '/dashboard/analytics?period=quarter&year=2026&quarter=4');
  assert.equal(quarterly.period.start, '2026-10-01');
  assert.equal(quarterly.period.end, '2026-12-31');
  const ranged = await request(director.account, '/dashboard/analytics?period=range&from=2026-11-01&to=2026-11-30');
  assert.deepEqual(ranged.totals, monthly.totals);
  const globalAnalytics = await request(director.account, '/dashboard/analytics');
  assert.equal(globalAnalytics.totals.researchProposals, await db.Research.count());
  assert.equal(globalAnalytics.totals.applicationsReviewed, await db.Research.count({ where: { status_id: 1 } }));
  assert.equal(globalAnalytics.totals.publishedResearch, await db.IncentiveForms.count());
  assert.equal(globalAnalytics.totals.presentedResearch, await db.RequestAssistanceForms.count());
  const ownerAnalytics = await request(owner.account, '/dashboard/analytics');
  assert.equal(ownerAnalytics.totals.researchProposals, await db.Research.count({ where: { created_by: owner.profile.id } }));
  assert.equal(ownerAnalytics.totals.publishedResearch, await db.IncentiveForms.count({ where: { created_by: owner.account.id } }));
  const strangerAnalytics = await request(stranger.account, '/dashboard/analytics');
  assert.equal(strangerAnalytics.totals.researchProposals, 0);
  assert.equal(strangerAnalytics.totals.publishedResearch, 0);
  const coordinatorAnalytics = await request(coordinator.account, '/dashboard/analytics');
  assert.equal(coordinatorAnalytics.scope, 'Assigned researchers');
  const assignmentRows = await db.Endorsements.findAll({ where: { endorsement_rep_id: coordinator.profile.id, form_type_id: 1 } });
  assert.equal(coordinatorAnalytics.totals.researchProposals, await db.Research.count({ where: { id: assignmentRows.map(row => row.research_id) } }));

  // Stable pagination for identical timestamps, account isolation, idempotent read controls.
  const sameTime = new Date('2026-10-25T12:00:00Z');
  for (let index = 0; index < 3; index++) {
    const row = await db.notifications.create({ user_account_id: stranger.account.id, notification: `Pagination ${index}`, read_status: 0,
      dedupe_key: `test:${Date.now()}:${index}`, created_at: sameTime });
    extras.push(row.id);
  }
  const first = await list(stranger, '?limit=2');
  const second = await list(stranger, `?limit=2&cursor=${first.next_cursor}`);
  assert.deepEqual([...first.notifications, ...second.notifications].map(row => row.id), [...extras].reverse());
  assert.equal(first.unread_count, 3);
  await request(owner.account, `/notifications/${extras[0]}/read`, 'PATCH', {}, 404);
  for (let index = 0; index < 2; index++) await request(stranger.account, `/notifications/${extras[0]}/read`, 'PATCH', {});
  assert.equal((await list(stranger, '?unread=true')).unread_count, 2);
  await request(stranger.account, '/notifications/read-all', 'PATCH', {});
  assert.equal((await list(stranger, '?unread=true')).notifications.length, 0);
  assert.ok((await list(owner)).unread_count > 0);
  console.log(`Notification integration passed (${checks} HTTP checks plus recipient, rollback, backfill and pagination assertions).`);
}
async function cleanup() {
  for (const [type, id] of applications.reverse()) {
    await db.notifications.destroy({ where: { application_type: type, application_id: id }, force: true });
    const formType = type === 'research' ? 1 : type === 'assistance' ? 2 : 3;
    await db.Endorsements.destroy({ where: { research_id: id, form_type_id: formType }, force: true });
    if (type === 'research') {
      await require('./helpers/monitoring-fixtures')(id);
      for (const model of [db.ResearchVersions, db.ResearchInvestigators, db.BudgetBreakdowns, db.ResearchDocuments]) await model.destroy({ where: { research_id: id }, force: true });
      await db.Research.destroy({ where: { id }, force: true });
    } else {
      if (type === 'incentive') await db.IncentiveFiles.destroy({ where: { incentive_form_id: id }, force: true });
      await (type === 'assistance' ? db.RequestAssistanceForms : db.IncentiveForms).destroy({ where: { id }, force: true });
    }
  }
  if (extras.length) await db.notifications.destroy({ where: { id: extras }, force: true });
  if (profiles.length) await db.User.destroy({ where: { id: profiles.map(row => row.id) }, force: true });
  if (accounts.length) await db.UserAccount.destroy({ where: { id: accounts.map(row => row.id) }, force: true, hooks: false });
  if (department) await db.Departments.destroy({ where: { id: department.id }, force: true });
  if (server) await new Promise(resolve => server.close(resolve));
  await db.sequelize.close();
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(cleanup);
