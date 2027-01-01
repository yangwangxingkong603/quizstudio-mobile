// Daily content transport. No account identifiers or learning data are sent.
export const DAILY_PREFIX='ai-daily:';
export const DAILY_BANK='__ai_daily__';
export const dailyId=date=>DAILY_PREFIX+date;
export const isDaily=id=>typeof id==='string'&&id.startsWith(DAILY_PREFIX);
export const dayFromId=id=>id.slice(DAILY_PREFIX.length);
export const beijingDay=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
export function validDay(day){
 if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
 const time=Date.parse(day+'T00:00:00Z');
 return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===day;
}
const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
const text=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const kinds=new Set(['单选题','多选题','判断题','填空题']);
export const normalizeFill=v=>String(v).normalize('NFKC').trim().replace(/^`([^`]+)`$/,'$1').toLocaleLowerCase('en-US');
const isHttps=url=>{try{return typeof url==='string'&&new URL(url).protocol==='https:';}catch{return false;}};
export function readCatalog(input){
 assert(input?.schema===1&&Array.isArray(input.days)&&input.days.length<=10000,'每日题库目录格式不支持');
 const dates=new Set();
 for(const item of input.days){
  assert(validDay(item.date)&&!dates.has(item.date)&&text(item.topic,120)&&Number.isInteger(item.count)&&item.count>=1&&item.count<=50,'每日题库目录数据无效');
  dates.add(item.date);
 }
 return [...input.days].sort((a,b)=>b.date.localeCompare(a.date));
}
export function readDailyPack(input,expectedDate=input?.date){
 assert(input?.schema===1&&validDay(input.date)&&input.date===expectedDate&&text(input.topic,120)&&Array.isArray(input.questions)&&input.questions.length>=1&&input.questions.length<=50,'每日题库格式无效');
 const ids=new Set();
 const questions=input.questions.map((q,i)=>{
  assert(q&&typeof q.id==='string'&&/^[a-zA-Z0-9_-]{1,40}$/.test(q.id)&&!ids.has(q.id)&&kinds.has(q.kind)&&text(q.stem,2000)&&text(q.explanation,3000),'每日题目内容无效');
  ids.add(q.id);
  assert(Array.isArray(q.keys)&&q.keys.length>=1&&q.keys.length<=15&&q.keys.every(s=>text(s,250)),'每日题目答案无效');
  const keys=[...q.keys];
  assert(new Set(keys).size===keys.length,'每日题目存在重复答案');
  assert(Array.isArray(q.options),'每日题目选项无效');
  const options=q.options.map(o=>{assert(o&&text(o.key,24)&&text(o.text,500),'每日题目选项无效');return {key:o.key,text:o.text};});
  if(q.kind==='填空题')assert(options.length===0&&new Set(keys.map(normalizeFill)).size===keys.length&&keys.every(k=>normalizeFill(k)),'填空题格式无效');
  else {
   assert(options.length>=2&&options.length<=10&&new Set(options.map(o=>o.key)).size===options.length&&keys.every(k=>options.some(o=>o.key===k)),'选项或正确答案不一致');
   assert(q.kind==='多选题'?keys.length>=2:keys.length===1,'正确答案数量与题型不符');
   if(q.kind==='判断题')assert(options.length===2&&options.every(o=>['正确','错误'].includes(o.key)),'判断题选项无效');
  }
  const references=q.references??[];
  assert(Array.isArray(references)&&references.length<=5&&references.every(isHttps),'学习来源必须为 HTTPS 链接');
  return {kind:q.kind,section:'AI 每日题库',location:input.date,number:String(i+1),stem:q.stem,options,answer:q.kind==='填空题'?keys[0]:keys.join('、'),keys,explanation:q.explanation,references:[...references],raw:'',name:input.topic,source:'AI 每日题库',key:q.id,content:JSON.stringify([q.kind,q.stem,options,keys]),duplicate:false};
 });
 return {date:input.date,topic:input.topic,questions};
}
async function get(path){
 const signal=typeof AbortSignal.timeout==='function'?AbortSignal.timeout(6500):undefined;
 const response=await fetch(new URL('./ai-daily/'+path,import.meta.url),{cache:'no-store',credentials:'omit',signal});
 if(!response.ok)throw Error('暂时无法下载每日题库');
 return response.json();
}
export async function fetchCatalog(){return readCatalog(await get('catalog.json'));}
export async function fetchDaily(day){assert(validDay(day),'日期无效');const raw=await get(day+'.json');readDailyPack(raw,day);return raw;}
