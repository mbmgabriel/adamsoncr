const test=require('node:test');const assert=require('node:assert/strict');const XLSX=require('xlsx');
const {fileType,isLiquidation}=require('../app/services/monitoring/upload-types');
for(const [ext,mime] of [['xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],['xls','application/vnd.ms-excel']]){
 test(`valid ${ext} workbook is recognized by content`,()=>{const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['Amount'],[123]]),'Liquidation');const buffer=XLSX.write(book,{type:'buffer',bookType:ext});assert.equal(fileType({originalname:'liquidation.'+ext,buffer}),mime);});
}
test('spoofed extensions and malformed ZIP documents are rejected',()=>{
 for(const [name,data] of [['fake.xlsx',Buffer.from('%PDF-1.4')],['fake.xls',Buffer.from('not Excel')],['fake.xlsx',Buffer.from([80,75,3,4,0,0,0,0])]])assert.equal(fileType({originalname:name,buffer:data}),null);
});
test('Excel is scoped to the three liquidation tranches',()=>{for(const key of ['liquidation_1','liquidation_2','liquidation_3'])assert(isLiquidation(key));for(const key of ['draft','fund_1','liquidation_4',undefined])assert(!isLiquidation(key));});
