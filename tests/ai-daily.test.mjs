import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {readCatalog,readDailyPack,dailyId} from '../ai-daily.mjs';
import {offlineOperation} from '../offline-api.mjs';
import {empty,validate,gradeQuestion} from '../quizpack.mjs';
const pack=JSON.parse(fs.readFileSync(new URL('../ai-daily/2027-01-01.json',import.meta.url),'utf8'));
const catalog=JSON.parse(fs.readFileSync(new URL('../ai-daily/catalog.json',import.meta.url),'utf8'));
const initial=()=>({dataset:empty(),revision:0,backups:[]});
const answer=(s,g,selected)=>offlineOperation(s,'answer',{id:g.round.id,pos:g.round.cursor,selected});
function legacyState(){
 const s=initial(),d=s.dataset,t='legacy-task',b='old-import',qid='old-question',v='old-version',created='2026-12-27T00:00:00Z';
 d.tasks.push({id:t,name:'原有题库',created,archived:0});
 d.imports.push({id:b,task:t,created,report:JSON.stringify({files:[],issues:[]})});
 d.questions.push({id:qid,task:t,current:v,stable:'old-key',position:0});
 d.versions.push({id:v,question:qid,batch:b,body:JSON.stringify({kind:'单选题',stem:'旧题',options:[{key:'A',text:'A'},{key:'B',text:'B'}],keys:['A'],answer:'A',source:'本地文件'})});
 const g=offlineOperation(s,'start',{task:t,mode:'全部'});
 offlineOperation(s,'favorite',{question:qid,on:true,round:g.round.id});answer(s,g,['B']);
 validate(d);return s;
}
test('catalog and daily bank validate; malformed or duplicate data rejected',()=>{
 assert.equal(readCatalog(catalog)[0].count,10);assert.equal(readDailyPack(pack).questions.length,10);
 assert.throws(()=>readCatalog({schema:1,days:[...catalog.days,...catalog.days]}));
 const broken=structuredClone(pack);broken.questions[0].keys=['Z'];assert.throws(()=>readDailyPack(broken));
 const future=structuredClone(pack);future.date='2027-02-30';assert.throws(()=>readDailyPack(future));
 const dup=structuredClone(pack);dup.questions[1].id=dup.questions[0].id;assert.throws(()=>readDailyPack(dup));
 const script=structuredClone(pack);script.questions[0].references=['javascript:alert(1)'];assert.throws(()=>readDailyPack(script));
});
test('daily imports are append-only and preserve old learning records',()=>{
 const s=legacyState(),before=structuredClone(s.dataset), result=offlineOperation(s,'dailyImport',{pack});assert.equal(result.added,true);
 for(const table of Object.keys(before))assert.deepEqual(s.dataset[table].slice(0,before[table].length),before[table]);
 assert.equal(s.dataset.questions.length,11);assert.equal(offlineOperation(s,'dailyImport',{pack}).added,false);assert.equal(s.dataset.questions.length,11);
 const next=structuredClone(pack);next.date='2027-01-02';next.topic='第二天';assert.equal(offlineOperation(s,'dailyImport',{pack:next}).added,true);assert.equal(s.dataset.tasks.length,3);validate(s.dataset);
});
test('all 10 answers grade correctly, explanations unavailable before submitting',()=>{
 const s=initial();offlineOperation(s,'dailyImport',{pack});let g=offlineOperation(s,'start',{task:dailyId(pack.date),mode:'全部'});
 const ans=['B','C','A','D','B','错误','正确','错误','skill.md','$reading-script'];
 for(let i=0;i<ans.length;i++){
  assert.equal(g.item.explanation,undefined);assert.equal(g.item.answer,undefined);
  g=answer(s,g,[ans[i]]);assert.equal(g.correct,true);assert.ok(g.item.explanation);if(i<ans.length-1)g=offlineOperation(s,'move',{id:g.round.id,pos:i+1});
 }
 assert.equal(g.round.correct,10);assert.equal(g.round.answered,10);assert.ok(g.round.completed);validate(s.dataset);
});
test('fill draft and wrong-answer state survive resume',()=>{
 const s=initial();offlineOperation(s,'dailyImport',{pack});let g=offlineOperation(s,'start',{task:dailyId(pack.date),mode:'全部'});
 const id=g.round.id;g=offlineOperation(s,'move',{id,pos:9});offlineOperation(s,'draft',{id,pos:9,selected:['$']});
 g=offlineOperation(s,'resume',{task:dailyId(pack.date),id});assert.deepEqual(g.item.selected,['$']);g=answer(s,g,['$']);assert.equal(g.correct,false);assert.deepEqual(g.item.answer,['$reading-script']);assert.equal(s.dataset.wrong.length,1);validate(s.dataset);
 assert.equal(gradeQuestion({kind:'填空题',keys:['API','应用程序编程接口']},[' api ']),true);
});
