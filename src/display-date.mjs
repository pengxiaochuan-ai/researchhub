// Times in the workspace are Beijing time. A civil date is not an instant.
const formatter=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
export function displayDate(value,precision='minute'){
 if(value==null||value==='')return '未提供';
 const date=new Date(value);
 if(!Number.isFinite(+date))return '未提供';
 if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value))return date.toISOString().slice(0,10)===value?value:'未提供';
 return formatter.format(date).slice(0,precision==='second'?19:precision==='date'?10:16);
}
