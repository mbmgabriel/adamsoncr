const XLSX=require('xlsx');
const path=require('path');
const excelTypes={'.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.xls':'application/vnd.ms-excel'};
function fileType(file){
  const ext=path.extname(file.originalname).toLowerCase(),buffer=file.buffer;
  if(ext==='.pdf'&&buffer.subarray(0,5).toString()==='%PDF-')return 'application/pdf';
  if(ext==='.png'&&buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png';
  if(['.jpg','.jpeg'].includes(ext)&&buffer[0]===255&&buffer[1]===216&&buffer[2]===255)return 'image/jpeg';
  if(!excelTypes[ext])return null;
  const signature=ext==='.xlsx'?Buffer.from([80,75,3,4]):Buffer.from([208,207,17,224,161,177,26,225]);
  if(!buffer.subarray(0,signature.length).equals(signature))return null;
  try{
    const workbook=XLSX.read(buffer,{type:'buffer',bookSheets:true});
    return Array.isArray(workbook.SheetNames)&&workbook.SheetNames.length?excelTypes[ext]:null;
  }catch{return null;}
}
module.exports={fileType,isLiquidation:key=>/^liquidation_[123]$/.test(key)};
