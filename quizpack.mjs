import {normalizeFill} from './ai-daily.mjs';
export const schema={
 tasks:'id name archived created',
 imports:'id task created report',
 questions:'id task stable current position',
 versions:'id question batch body',
 rounds:'id task mode created completed cursor',
 items:'round pos question version draft',
 answers:'round pos selected correct newwrong created',
 wrong:'question count active last',
 favorites:'question created',
 round_favorites:'round question',
 source_files:'batch name source bytes'
};
for(const name of Object.keys(schema))schema[name]=schema[name].split(' ');
export const tables=Object.keys(schema);
const compound={items:['round','pos'],answers:['round','pos'],round_favorites:['round','question'],source_files:['batch','name']};
export const keyOf=(table,row)=>JSON.stringify((compound[table]??[schema[table][0]]).map(k=>row[k]));
export const empty=()=>Object.fromEntries(tables.map(t=>[t,[]]));
const flag=new Set(['archived','correct','newwrong','active']), numeric=new Set(['position','cursor','pos','count']);
const nullable=new Set(['current','completed']);
const modes=new Set(['全部','错题','收藏','本轮错题']);
const kinds=new Set(['单选题','多选题','判断题','填空题']);
const assert=(test,message)=>{if(!test)throw Error(message);};
const same=(t,a,b)=>keyOf(t,a)===keyOf(t,b)&&schema[t].every(k=>a[k]===b[k]);
const parseObject=(value,context)=>{try{return JSON.parse(value);}catch{throw Error(context+' 格式无效');}};
export function choices(q,values,draft=false){
 if(q.kind==='填空题')return Array.isArray(values)&&((draft&&values.length===0)||(values.length===1&&typeof values[0]==='string'&&values[0].length<=250&&!!normalizeFill(values[0])));
 return Array.isArray(values)&&(draft||values.length>0)&&new Set(values).size===values.length&&values.every(x=>q.options.some(o=>o.key===x))&&(q.kind==='多选题'||values.length<=1);
}
export function grade(keys,selected){return JSON.stringify([...keys].sort())===JSON.stringify([...selected].sort());}
export function gradeQuestion(q,selected){return q.kind==='填空题'?selected.length===1&&q.keys.some(k=>normalizeFill(k)===normalizeFill(selected[0])):grade(q.keys,selected);}
export function validate(input){
 assert(input&&typeof input==='object','数据表缺失');
 const m={};
 for(const t of tables){
  assert(Array.isArray(input[t])&&input[t].length<=100000,'数据表无效：'+t);
  m[t]=new Map();
  for(const row of input[t]){
   assert(row&&typeof row==='object'&&Object.keys(row).length===schema[t].length,'记录结构无效：'+t);
   for(const k of schema[t])assert(nullable.has(k)&&row[k]===null|| (flag.has(k)?[0,1].includes(row[k]):numeric.has(k)?Number.isSafeInteger(row[k])&&row[k]>=0:typeof row[k]==='string'),'字段无效：'+t+'.'+k);
   const id=keyOf(t,row);assert(!m[t].has(id),'记录重复：'+t);m[t].set(id,row);
  }
 }
 const by=(t,...id)=>m[t].get(JSON.stringify(id)), versionBodies=new Map(), itemTotals=new Map(), stable=new Set();
 for(const x of input.imports){assert(by('tasks',x.task),'导入批次缺少任务');const report=parseObject(x.report,'导入报告');assert(report&&Array.isArray(report.files)&&Array.isArray(report.issues),'导入报告结构无效');}
 for(const x of input.questions){
  const key=JSON.stringify([x.task,x.stable]);assert(by('tasks',x.task)&&!stable.has(key)&&(!x.current||by('versions',x.current)?.question===x.id),'题目版本或稳定标识无效');stable.add(key);
 }
 for(const v of input.versions){
  assert(by('questions',v.question)?.task===by('imports',v.batch)?.task&&by('imports',v.batch),'题目版本缺少有效批次');
  const q=parseObject(v.body,'题目内容');
  assert(q&&kinds.has(q.kind)&&typeof q.stem==='string'&&Array.isArray(q.options)&&(q.kind==='填空题'?q.options.length===0&&Array.isArray(q.keys)&&q.keys.length>=1&&q.keys.every(k=>typeof k==='string'&&k.length<=250&&!!normalizeFill(k)):q.options.length>=2&&q.options.every(o=>o&&typeof o.key==='string'&&typeof o.text==='string')&&new Set(q.options.map(o=>o.key)).size===q.options.length&&choices(q,q.keys))&&typeof q.answer==='string','题目选项或标准答案无效');
  versionBodies.set(v.id,q);
 }
 for(const i of input.items){
  const question=by('questions',i.question),q=versionBodies.get(i.version);
  assert(question&&by('rounds',i.round)?.task===question.task&&by('versions',i.version)?.question===question.id&&choices(q,parseObject(i.draft,'草稿'),true),'轮次题目关联无效');
  itemTotals.set(i.round,(itemTotals.get(i.round)||0)+1);
 }
 for(const r of input.rounds)assert(modes.has(r.mode)&&by('tasks',r.task)&&r.cursor<(itemTotals.get(r.id)||0),'轮次任务或位置无效');
 for(const i of input.items)assert(i.pos<itemTotals.get(i.round),'轮次题目位置不连续');
 for(const a of input.answers){
  const i=by('items',a.round,a.pos),q=i&&versionBodies.get(i.version),answer=parseObject(a.selected,'作答记录');
  assert(q&&choices(q,answer)&&a.correct===Number(gradeQuestion(q,answer))&&(!a.correct||!a.newwrong),'答题记录与冻结版本不符');
 }
 for(const t of ['wrong','favorites','round_favorites'])for(const x of input[t])assert(by('questions',x.question)&&(t!=='round_favorites'||by('rounds',x.round)?.task===by('questions',x.question).task),'学习记录缺少题目或轮次');
 for(const f of input.source_files)assert(by('imports',f.batch)&&f.name&&f.bytes.length%4===0&&!/[^A-Za-z0-9+/]/.test(f.bytes.replace(/={1,2}$/,'')),'原始文件记录无效');
 return input;
}
export async function makePack(data,digest){
 const payload=JSON.stringify(validate(data));
 return {manifest:{format:'QuizStudio',version:1,created:new Date().toISOString(),encoding:'json-utf8',sha256:await digest(payload)},payload};
}
export async function readPack(pack,digest){
 assert(pack?.manifest?.format==='QuizStudio'&&pack.manifest.version===1&&pack.manifest.encoding==='json-utf8'&&typeof pack.payload==='string'&&pack.payload.length<90e6,'不支持此数据包格式或大小');
 assert(await digest(pack.payload)===pack.manifest.sha256,'数据包校验失败');
 return validate(parseObject(pack.payload,'数据包'));
}
export function merge(local,incoming,choice){
 const merged=empty(), additions={}, conflicts=[], differences={}, alternates=[];
 const immutable=new Set(['imports','versions','source_files','answers','round_favorites']);
 for(const table of tables){
  const rows=new Map(local[table].map(x=>[keyOf(table,x),{...x}]));
  additions[table]=0;differences[table]=0;
  for(const candidate of incoming[table]){
   const key=keyOf(table,candidate), previous=rows.get(key);
   if(!previous){rows.set(key,{...candidate});additions[table]++;continue;}
   if(same(table,previous,candidate))continue;
   differences[table]++;
   if(table==='wrong'){
    rows.set(key,{...(candidate.last>previous.last?candidate:previous),count:Math.max(previous.count,candidate.count),active:choice==='incoming'?candidate.active:previous.active});
    if(previous.active===candidate.active)continue;
   }else if(table==='favorites')continue;
   else if(table==='rounds'&&previous.task===candidate.task&&previous.mode===candidate.mode&&previous.created===candidate.created){
    rows.set(key,{...previous,cursor:choice==='incoming'?candidate.cursor:previous.cursor,completed:previous.completed||candidate.completed});
   }else if(table==='items'&&previous.question===candidate.question&&previous.version===candidate.version){
    rows.set(key,choice==='incoming'?{...candidate}:previous);
   }else if(table==='questions'&&previous.stable===candidate.stable&&previous.task===candidate.task){
    if(choice==='incoming')rows.set(key,{...candidate});
   }else if(table==='tasks'&&previous.created===candidate.created){
    if(choice==='incoming')rows.set(key,{...candidate});
   }else if(table==='answers'&&previous.selected===candidate.selected&&previous.correct===candidate.correct&&previous.created===candidate.created){
    continue;
   }else if(table==='answers'){
    const source=incoming.items.find(i=>i.round===candidate.round&&i.pos===candidate.pos);
    const localItem=local.items.find(i=>i.round===candidate.round&&i.pos===candidate.pos);
    if(source?.version===localItem?.version){
     alternates.push({answer:candidate,item:source});
     conflicts.push({table,key,blocking:false,retained:true});continue;
    }
   }else if(!immutable.has(table)){
    conflicts.push({table,key,blocking:true});continue;
   }
   conflicts.push({table,key,blocking:immutable.has(table)});
  }
  merged[table]=[...rows.values()];
 }
 for(const {answer,item} of alternates){
  const source=incoming.rounds.find(r=>r.id===answer.round);
  const identity=JSON.stringify([answer.round,answer.pos,answer.selected,answer.created]);
  const id='branch-'+Array.from(new TextEncoder().encode(identity),b=>b.toString(16).padStart(2,'0')).join('');
  if(merged.rounds.some(r=>r.id===id))continue;
  merged.rounds.push({...source,id,created:answer.created,completed:answer.created,cursor:0});
  merged.items.push({...item,round:id,pos:0});
  merged.answers.push({...answer,round:id,pos:0});
  additions.rounds++;additions.items++;additions.answers++;
 }
 const incomingTasks=new Set(incoming.tasks.map(x=>x.id)), affected=new Set(merged.questions.filter(q=>incomingTasks.has(q.task)).map(q=>q.id));
 const incomingFavorites=new Set(incoming.favorites.map(f=>f.question)), localFavorites=new Set(local.favorites.map(f=>f.question));
 differences.favoritesRemoved=local.favorites.filter(f=>affected.has(f.question)&&!incomingFavorites.has(f.question)).length;
 differences.favoritesAdded=incoming.favorites.filter(f=>affected.has(f.question)&&!localFavorites.has(f.question)).length;
 if(choice==='incoming')merged.favorites=merged.favorites.filter(f=>!affected.has(f.question)||incomingFavorites.has(f.question));
 else merged.favorites=merged.favorites.filter(f=>localFavorites.has(f.question)||!local.questions.some(q=>q.id===f.question)||choice!=='local');
 // Recount distinct incorrect answers while retaining an existing manual removal.
 const itemBy=new Map(merged.items.map(i=>[keyOf('items',i),i]));
 const wrongCounts=new Map();
 for(const a of merged.answers)if(!a.correct){
  const id=itemBy.get(keyOf('items',a))?.question;
  if(id)wrongCounts.set(id,(wrongCounts.get(id)||0)+1);
 }
 for(const w of merged.wrong)w.count=Math.max(w.count,wrongCounts.get(w.question)||0);
 return {data:merged,additions,differences,conflicts,existingTasks:incoming.tasks.length-additions.tasks};
}
