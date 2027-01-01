import {openStore,access} from './offline-store.mjs';
import {parseBrowser,digest,bytesFrom64} from './browser-parser.mjs';
import {empty,gradeQuestion,choices,validate,makePack,readPack,merge} from './quizpack.mjs';
import {dailyId,readDailyPack} from './ai-daily.mjs';
const json=JSON.stringify, parse=JSON.parse, uuid=()=>crypto.randomUUID(), now=()=>new Date().toISOString();
const fail=message=>{throw Error(message);};
const readOnly=new Set(['home','round','list','export','backups','packExport']);
const initial=()=>({dataset:empty(),revision:0,backups:[]});
const drafts=new Map(), packages=new Map();
const stash=(map,value)=>{
 while(map.size>=3)map.delete(map.keys().next().value);
 const token=uuid();map.set(token,value);return token;
};
let connection;
const open=()=>connection??=openStore().catch(e=>{connection=null;throw e;});
function save(state){
 const name=now().replace(/[:.]/g,'-')+'-'+uuid().slice(0,8);
 state.backups=[{name,data:structuredClone(state.dataset),roundActivity:structuredClone(state.roundActivity??{})},...state.backups].slice(0,3);
 return name;
}
function diff(d,id,questions){
 if(!id)return [];
 const old=new Map(d.questions.filter(q=>q.task===id&&q.current).map(q=>[q.stable,parse(d.versions.find(v=>v.id===q.current).body)]));
 const rows=questions.map(q=>{
  const previous=old.get(q.key);old.delete(q.key);
  return {state:previous?(json(previous)===json(q)?'未变化':'修改'):'新增',question:q,previous,key:q.key};
 });
 return rows.concat([...old].map(([key,previous])=>({key,previous,state:'删除'})));
}
export function offlineOperation(state,route,b){
 const d=state.dataset;
 const activity=state.roundActivity??{};
 const task=id=>d.tasks.find(x=>x.id===id)||fail('找不到任务');
 const round=id=>d.rounds.find(x=>x.id===id)||fail('找不到轮次');
 const items=id=>d.items.filter(i=>i.round===id).sort((a,b)=>a.pos-b.pos);
 const answers=id=>d.answers.filter(a=>a.round===id);
 const body=id=>parse(d.versions.find(v=>v.id===id).body);
 const favorite=id=>d.favorites.find(f=>f.question===id);
 const wrong=id=>d.wrong.find(w=>w.question===id);
 const lastVersion=q=>q.current||d.versions.findLast(v=>v.question===q.id)?.id;
 const questions=id=>d.questions.filter(q=>q.task===id).sort((a,b)=>a.position-b.position);
 function operated(id){
  return Object.hasOwn(state.roundActivity??{},id)?state.roundActivity[id]:null;
 }
 function touch(id,shuffle){
  const prior=operated(id);
  const at=Math.max(Date.now(),(state.lastRoundActivity??0)+1);
  state.lastRoundActivity=at;
  state.roundActivity={...state.roundActivity,[id]:{at,shuffle:shuffle==null?prior?.shuffle:Number(!!shuffle)}};
 }
 function summary(id){
  const a=answers(id);
  const r=round(id), usage=operated(id);
  const lastActivity=usage?.at??a.reduce((latest,answer)=>Math.max(latest,Date.parse(answer.created)||0),Date.parse(r.created)||0);
  return {...r,shuffle:usage?.shuffle??null,lastActivity,total:items(id).length,answered:a.length,correct:a.filter(x=>x.correct).length,newwrong:a.reduce((n,x)=>n+x.newwrong,0),newfavorites:d.round_favorites.filter(f=>f.round===id).length};
 }
 function view(id,position){
  const r=summary(id);
  if(position!==undefined)r.cursor=position;
  const i=items(id)[r.cursor], a=answers(id).find(x=>x.pos===i.pos);
  const {keys,answer,raw,explanation,references,...q}=body(i.version);
  return {round:r,item:{...q,id:i.question,favorite:!!favorite(i.question),selected:parse(a?.selected??i.draft),correct:a?.correct??null,submitted:!!a,answer:a?(q.kind==='填空题'?[keys[0]]:keys):undefined,explanation:a?explanation:undefined,references:a?references:undefined}};
 }
 switch(route){
 case 'home':{
  const tasks=d.tasks.map(x=>({...x,total:questions(x.id).filter(q=>q.current).length})).sort((a,b)=>a.archived-b.archived||b.created.localeCompare(a.created));
  const t=tasks.find(x=>x.id===b.task)||tasks[0];if(!t)return {tasks,roots:[]};
  const q=questions(t.id), ids=new Set(q.filter(x=>x.current).map(x=>x.id)), rounds=d.rounds.filter(r=>r.task===t.id).sort((a,b)=>b.created.localeCompare(a.created)).map(r=>summary(r.id));
  const answered=new Set(d.answers.map(a=>json([a.round,a.pos])));
  const pending=rounds.filter(r=>!r.completed).sort((a,b)=>b.lastActivity-a.lastActivity)[0];
  return {tasks,task:t,roots:[],rounds,pending:pending?.id??null,stats:{total:ids.size,done:new Set(d.items.filter(i=>ids.has(i.question)&&answered.has(json([i.round,i.pos]))).map(i=>i.question)).size,
   attempts:rounds.reduce((n,r)=>n+r.answered,0),wrong:q.filter(x=>wrong(x.id)?.active).length,favorites:q.filter(x=>favorite(x.id)).length},
   imports:d.imports.filter(x=>x.task===t.id).sort((a,b)=>b.created.localeCompare(a.created)).map(x=>({...x,report:parse(x.report)}))};
 }
 case 'dailyImport':{
  const pack=readDailyPack(b.pack),id=dailyId(pack.date);
  // Immutable per-day imports: refreshing never resets or reassigns any progress.
  if(d.tasks.some(t=>t.id===id))return {id,added:false};
  const batch=id+':batch',created=pack.date+'T00:00:00+08:00';
  d.tasks.push({id,name:'AI 每日题库 · '+pack.date+' · '+pack.topic,created,archived:0});
  d.imports.push({id:batch,task:id,created,report:json({files:[{name:pack.date+'.json',source:'AI 每日题库'}],issues:[]})});
  pack.questions.forEach((q,position)=>{
   const qid=id+':'+q.key,version=qid+':v1';
   d.questions.push({id:qid,task:id,current:version,stable:q.key,position});
   d.versions.push({id:version,question:qid,batch,body:json(q)});
  });
  validate(d);
  return {id,added:true};
 }
 case 'import':{
  const p=drafts.get(b.token);if(!p||!p.questions.length)fail('请先预览可导入的题目');
  const id=p.task||uuid(), batch=uuid(), current=p.task&&task(id);
  if(current){
   if(p.baseline!==d.imports.filter(i=>i.task===id).length)fail('预览已过期，请重新扫描');
   if(p.issues.length||!b.reviewed&&p.changes.some(c=>c.state==='修改'&&c.question.content!==c.previous.content))fail('请先处理异常并核对版本对应关系');
   save(state);
  }else d.tasks.push({id,name:String(b.name||p.reports[0].name).trim().slice(0,120)||'新题库',created:now(),archived:0});
  d.imports.push({id:batch,task:id,created:now(),report:json({files:p.reports,issues:p.issues})});
  const names=new Set();
  for(const f of p.files){
   if(names.has(f.name))fail('同一批次不能包含同名的源文件路径');
   names.add(f.name);d.source_files.push({batch,name:f.name,source:f.source,bytes:f.encoded});
  }
  for(const change of p.changes.filter(c=>c.state==='删除'))questions(id).find(x=>x.stable===change.key).current=null;
  const existing=new Map(questions(id).map(q=>[q.stable,q]));
  p.questions.forEach((q,position)=>{
   let row=existing.get(q.key);
   if(!row){row={id:uuid(),task:id,current:null,stable:q.key,position};d.questions.push(row);}
   row.position=position;
   if(row.current&&d.versions.find(v=>v.id===row.current).body===json(q))return;
   row.current=uuid();d.versions.push({id:row.current,question:row.id,batch,body:json(q)});
  });
  return {id};
 }
 case 'rename':{const name=String(b.name??'').trim();if(!name)fail('请输入任务名称');task(b.task).name=name.slice(0,120);return {};}
 case 'archive':task(b.task).archived=Number(!!b.archived);return {};
 case 'delete':{
  const t=task(b.task);if(b.confirm!==t.name)fail('任务名称确认不匹配');const name=save(state);
  const q=new Set(questions(t.id).map(x=>x.id)), r=new Set(d.rounds.filter(x=>x.task===t.id).map(x=>x.id)), batches=new Set(d.imports.filter(x=>x.task===t.id).map(x=>x.id));
  for(const table of ['wrong','favorites','versions','items','round_favorites'])d[table]=d[table].filter(x=>!q.has(x.question));
  d.answers=d.answers.filter(x=>!r.has(x.round));d.rounds=d.rounds.filter(x=>!r.has(x.id));d.questions=d.questions.filter(x=>!q.has(x.id));
  d.source_files=d.source_files.filter(x=>!batches.has(x.batch));d.imports=d.imports.filter(x=>!batches.has(x.id));d.tasks=d.tasks.filter(x=>x.id!==t.id);
  state.roundActivity=Object.fromEntries(Object.entries(activity).filter(([key])=>!r.has(key)));
  return {name};
 }
 case 'start':{
  const t=task(b.task);if(t.archived)fail('请先恢复已归档任务');
  let selected;
  if(b.mode==='本轮错题'){
   if(round(b.previous).task!==t.id)fail('轮次不属于当前任务');
   const wrongPos=new Set(answers(b.previous).filter(a=>!a.correct).map(a=>a.pos));
   selected=items(b.previous).filter(i=>wrongPos.has(i.pos));
  }else{
   if(!['全部','错题','收藏'].includes(b.mode))fail('未知练习模式');
   selected=questions(t.id).filter(q=>b.mode==='全部'?q.current:b.mode==='错题'?wrong(q.id)?.active:favorite(q.id)).map(q=>({question:q.id,version:lastVersion(q)}));
  }
  if(b.single)selected=selected.filter(q=>q.question===b.single);
  if(!selected.length)fail('当前没有可练习的题目');
  if(b.shuffle)for(let i=selected.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[selected[i],selected[j]]=[selected[j],selected[i]];}
  const id=uuid();d.rounds.push({id,task:t.id,mode:b.mode,created:now(),completed:null,cursor:0});
  selected.forEach((q,pos)=>d.items.push({round:id,pos,question:q.question,version:q.version,draft:'[]'}));
  touch(id,b.shuffle??false);
  return view(id);
 }
 case 'resume':{
  task(b.task);
  const pending=b.id?summary(b.id):d.rounds.filter(x=>x.task===b.task&&!x.completed).map(x=>summary(x.id)).sort((a,b)=>b.lastActivity-a.lastActivity)[0];
  if(!pending||pending.task!==b.task||pending.completed)fail('没有待继续的答题任务');
  touch(pending.id);return view(pending.id);
 }
 case 'round':return view(b.id);
 case 'move':{
  if(!Number.isInteger(b.pos)||b.pos<0||b.pos>=items(b.id).length)fail('题目位置无效');
  round(b.id).cursor=b.pos;touch(b.id);return view(b.id);
 }
 case 'draft':case 'answer':{
  const r=round(b.id),i=items(b.id)[b.pos], a=answers(b.id).find(x=>x.pos===b.pos), selected=b.selected;
  if(!i||!Number.isInteger(b.pos))fail('题目位置无效');
  if(a)return {correct:!!a.correct,repeated:true};
  const q=body(i.version);
  if(!choices(q,selected,route==='draft'))fail('答案无效');
  if(route==='draft'){i.draft=json(selected);touch(r.id);return {};}
  const correct=gradeQuestion(q,selected), date=now(), prior=wrong(i.question), fresh=!correct&&!prior?.active?1:0;
  if(!correct){if(prior)Object.assign(prior,{count:prior.count+1,last:date,active:1});else d.wrong.push({question:i.question,count:1,active:1,last:date});}
  d.answers.push({round:r.id,pos:i.pos,selected:json(selected),correct:Number(correct),newwrong:fresh,created:date});
  const sequence=items(r.id), answered=new Set(answers(r.id).map(row=>row.pos));
  if(!r.completed&&answered.size===sequence.length)r.completed=date;
  let advance=null;
  if(!r.completed&&r.cursor===i.pos){
   advance=sequence.find(row=>row.pos>i.pos&&!answered.has(row.pos))?.pos??sequence.find(row=>!answered.has(row.pos))?.pos??null;
   if(advance!==null)r.cursor=advance;
  }
  touch(r.id);
  return {...view(r.id,i.pos),advance,correct};
 }
 case 'favorite':case 'removeWrong':{
  const q=d.questions.find(x=>x.id===b.question);if(!q)fail('找不到题目');
  if(route==='removeWrong'){const w=wrong(q.id);if(w)w.active=0;return {};}
  if(b.round){
   const r=round(b.round);
   if(r.task!==q.task||!items(r.id).some(i=>i.question===q.id))fail('题目不在此轮次');
   touch(r.id);
  }
  if(b.on&&!favorite(q.id)){
   d.favorites.push({question:q.id,created:now()});
   if(b.round){
    const r=round(b.round);
    if(!r.completed&&!d.round_favorites.some(f=>f.round===r.id&&f.question===q.id))d.round_favorites.push({round:r.id,question:q.id});
   }
  }else if(!b.on)d.favorites=d.favorites.filter(f=>f.question!==q.id);
  return {};
 }
 case 'list':{
  task(b.task);
  const isWrong=b.mode==='错题';
  return questions(b.task).filter(q=>isWrong?wrong(q.id)?.active:favorite(q.id)).map(q=>{
   const positions=new Map(d.items.filter(i=>i.question===q.id).map(i=>[json([i.round,i.pos]),i.version]));
   return {id:q.id,current:q.current,...body(lastVersion(q)),...(isWrong?wrong(q.id):favorite(q.id)),
    history:d.answers.filter(a=>positions.has(json([a.round,a.pos]))).map(a=>({created:a.created,correct:a.correct,selected:parse(a.selected),version:positions.get(json([a.round,a.pos]))})).sort((a,b)=>b.created.localeCompare(a.created))};
  }).sort((a,c)=>isWrong?(!b.byTime?c.count-a.count:0)||c.last.localeCompare(a.last):c.created.localeCompare(a.created));
 }
 case 'export':{
  task(b.task);
  if(b.type==='bank')return questions(b.task).filter(q=>q.current).map(q=>body(q.current));
  const rounds=d.rounds.filter(r=>r.task===b.task).map(r=>summary(r.id));
  return {rounds,answers:rounds.flatMap(r=>answers(r.id).map(a=>{const i=items(r.id)[a.pos];return {...a,question:i.question,version:i.version,selected:parse(a.selected),body:body(i.version)};}))};
 }
 case 'prepareUpdate':{
  if(typeof b.version!=='string'||!/^\d+\.\d+\.\d+$/.test(b.version))fail('程序版本无效');
  if(state.releaseBackup===b.version)return {};
  const name=d.tasks.length?save(state):null;
  state.releaseBackup=b.version;
  return {name};
 }
 case 'backup':return {name:save(state)};
 case 'backups':return state.backups.map(x=>x.name);
 case 'restore':{
  const snapshot=state.backups.find(s=>s.name===b.name);
  if(!snapshot||!b.confirm)fail('请确认恢复文件');
  validate(snapshot.data);const protectedBackup=save(state);state.dataset=structuredClone(snapshot.data);
  if(snapshot.roundActivity)state.roundActivity=structuredClone(snapshot.roundActivity);
  return {protectedBackup};
 }
 case 'packExport':return d;
 case 'packCommit':{
  const p=packages.get(b.token);
  if(!p||p.baseline!==state.revision||!['local','incoming','union'].includes(b.choice))fail('预览已过期，请重新预览');
  const result=merge(d,p.incoming,b.choice);
  if(result.conflicts.some(c=>c.blocking))fail('双方有同一条不可变记录的分歧。当前数据已保留，请分别保存两份备份。');
  validate(result.data);const name=save(state);state.dataset=result.data;return {name};
 }
 default:fail('离线接口不存在');
 }
}
async function transact(route,b){
 const db=await open(), write=!readOnly.has(route);
 return access(db,write,existing=>{
  const state=existing||initial(), result=offlineOperation(state,route,b);
  if(write)state.revision++;
  return {state,result};
 });
}
const current=async()=>access(await open(),false,s=>({result:s??initial()}));
export async function offlineApi(route,b={}){
 if(route==='preview'){
  if(b.path)fail('手机离线版请使用系统文件选择器');
  const entries=b.files||[];
  if(!entries.length||entries.length>150||entries.reduce((n,f)=>n+f.data.length,0)>43e6)fail('最多 150 个文件，合计 32 MB');
  const files=entries.map(f=>({name:String(f.name).replaceAll('\\','/'),source:'本机文件 · '+f.name,encoded:f.data,data:bytesFrom64(f.data)}));
  const result=await parseBrowser(files), {dataset}=await current();
  if(b.task&&!dataset.tasks.some(t=>t.id===b.task))fail('找不到任务');
  const changes=diff(dataset,b.task,result.questions);
  const token=stash(drafts,{...result,files:files.map(({data,...f})=>f),changes,task:b.task,baseline:dataset.imports.filter(i=>i.task===b.task).length});
  return {...result,token,changes};
 }
 if(route==='cancel'){drafts.delete(b.token);return {};}
 if(route==='packExport')return makePack(await transact(route,b),digest);
 if(route==='packPreview'){
  const incoming=await readPack(b.pack,digest), state=await current();
  const {data:ignored,...report}=merge(state.dataset,incoming);
  return {...report,token:stash(packages,{incoming,baseline:state.revision})};
 }
 if(route==='packCancel'){packages.delete(b.token);return {};}
 const result=await transact(route,b);
 if(route==='import')drafts.delete(b.token);
 if(route==='packCommit'){packages.delete(b.token);drafts.clear();}
 if(route==='restore'){packages.clear();drafts.clear();}
 return result;
}
