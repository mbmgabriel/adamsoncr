const service=require('../../services/monitoring/admin');
module.exports={
  list:async(req,res,next)=>{try{
    const rows=await service.rows(req.query),page=Math.max(1,parseInt(req.query.page,10)||1),pageSize=6;
    res.set('Cache-Control','private, no-store');
    res.json({rows:rows.slice((page-1)*pageSize,page*pageSize),total:rows.length,page,pageSize});
  }catch(error){next(error);}},
  report:async(req,res,next)=>{try{
    const rows=await service.rows(req.query);
    const fields=['research_id','research_code','title','applicant','college','department','status','completion_percent','completed_requirements','applicable_requirements','awaiting_review','changes_requested'];
    const cell=value=>'"'+String(value??'').replace(/^(?:\s*[=+@-]|[\t\r\n])/,"'$&").replace(/"/g,'""')+'"';
    const values=rows.map(row=>[row.research_id,row.research_code,row.title,row.applicant,row.college,row.department,row.status,row.progress.percent,row.progress.completed,row.progress.applicable,row.progress.submitted,row.progress.changes]);
    res.set('Cache-Control','private, no-store');res.type('text/csv');res.attachment('monitoring-report.csv');
    res.send('\uFEFF'+[fields,...values].map(row=>row.map(cell).join(',')).join('\r\n'));
  }catch(error){next(error);}}
};
