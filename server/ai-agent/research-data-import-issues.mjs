// Only server-generated positions and fixed messages may cross the import boundary.
// No worksheet names, cell contents, subject codes, raw exceptions or target identifiers.
const limit=6;
const messages=new Map([
 ['unit','单位缺失或与目标不相容，请核对表头和表单单位'],
 ['number','请按表单填写有效数值'],
 ['boolean','请填写是或否'],
 ['select','请按表单选项填写'],
 ['not-applicable','该字段不接受“不适用”，请核对原记录和表单'],
 ['IMPORT_FIELD_REQUIRED','必填项为空，请核对原记录'],
 ['IMPORT_FIELD_OUT_OF_RANGE','超过表单允许范围'],
 ['IMPORT_EXISTING_DATA','已有录入内容，请核对原记录或按更正处理'],
 ['IMPORT_ANSWERS_INVALID','请核对字段类型、选项和范围'],
 ['FORM_REQUIRED_MISSING','表单未完整填写'],
 ['target','请核对被试、访视和可录入状态'],
 ['invalid','请核对字段类型和填写内容']
]);
export class ImportRowError extends Error {
 constructor(code,details){
  super(code);
  this.code=code;
  this.status=409;
  this.feedback='本次未写入。'+details.slice(0,limit).join('。')+'。'+(details.length>limit?'仅列出前6项，请修正后重新核对。':'');
 }
}
const index=n=>Number.isSafeInteger(n)&&n>0&&n<=10001;
export function importIssues(preview){
 const details=new Set();
 let firstCode;
 function add(file,row,column,reason){
  if(details.size>limit)return;
  firstCode??=reason==='unit'?'DATA_IMPORT_UNIT_REQUIRED':'DATA_IMPORT_INVALID_ROWS';
  const fileNo=preview.files.indexOf(file)+1;
  const sheets=[...new Set(file.fields.map(f=>f.sheet))],sheetNo=sheets.indexOf(row.sheet)+1;
  const prefix=(preview.files.length>1&&index(fileNo)?'文件'+fileNo+' ':'')+(sheets.length>1&&index(sheetNo)?'工作表'+sheetNo+' ':'');
  const line=reason!=='unit'&&index(row.rowNumber)?'第'+row.rowNumber+'行':'';
  const col=index(column)?'第'+column+'列'+(reason==='unit'?'表头':''):'';
  details.add(prefix+line+col+'，'+(messages.get(reason)??messages.get('invalid')));
 }
 function check(){if(details.size)throw new ImportRowError(firstCode,[...details]);}
 return {add,check};
}
export function reportCaptureIssues(preview,mapped,errors){
 const issues=importIssues(preview);
 for(const error of errors){
  // Capture core row numbers count the compacted rows. Use the attached
  // source reference to recover actual coordinates including blank lines.
  const source=mapped.rows.find(r=>r.rowNumber===error.rowNumber)?.source;
  if(!source)continue;
  const file=preview.files.find(f=>f.fileId===source.fileId);
  if(!file)continue;
  const column=mapped.mapping.find(m=>m.fileId===file.fileId&&m.sheet===source.sheet&&m.targetKey===error.fieldKey)?.column;
  issues.add(file,source,column,messages.has(error.code)?error.code:'target');
 }
 issues.check();
}
