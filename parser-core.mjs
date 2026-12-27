export const kinds=['单选题','多选题','判断题'];
export const formats=/\.(xlsx|docx|txt|md|zip|pdf)$/i;
const decode=x=>x?new TextDecoder().decode(x):'';
const kindLabel=s=>s.trim().replace('项选择','选');
const headers={stem:['题目内容','题干','题目'],number:['序号','编号','题号'],answer:['正确答案','标准答案','参考答案','答案'],kind:['题型']};
const columnLabels=(row,names)=>Object.keys(row).filter(k=>names.includes(row[k].trim()));
const optionLabel=s=>s.trim().normalize('NFKC').match(/^(?:选项\s*)?([A-Z])$/)?.[1];
const media='[QuizStudio:non-text-content]';

function normalizePath(value){
 const parts=[];
 for(const part of value.split('/')){if(part==='..')parts.pop();else if(part&&part!=='.')parts.push(part);}
 return parts.join('/');
}
const xml=s=>s.replace(/&#(x[0-9a-f]+|\d+);|&(amp|lt|gt|quot|apos);/gi,(_,n,k)=>n?String.fromCodePoint(n[0]==='x'?parseInt(n.slice(1),16):Number(n)):({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"})[k]);
const attr=(s,k)=>xml(s.match(new RegExp('(?:^|\\s)'+k+'="([^"]*)"'))?.[1]??'');
const rich=s=>[...s.replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/g,'').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m=>xml(m[1])).join('');
function sheets(b,unzip){
 const zip=unzip(b), get=k=>decode(zip.get(k))??'';
 const strings=[...get('xl/sharedStrings.xml').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m=>rich(m[1]));
 const rel=new Map([...get('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s([^>]+)>/g)].map(m=>[attr(m[1],'Id'),attr(m[1],'Target')]));
 return [...get('xl/workbook.xml').matchAll(/<sheet\s([^>]+)>/g)].map(m=>{
  const target=rel.get(attr(m[1],'r:id'))??'', name=attr(m[1],'name');
  const data=get(target.startsWith('/')?target.slice(1):normalizePath('xl/'+target));
  if(!data)throw Error('无法读取工作表 '+name);
  if(/<(?:drawing|legacyDrawingHF|picture)\b/.test(data))return [name,[],true];
  return [name,[...data.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)].map(r=>[attr(r[1],'r'),Object.fromEntries([...(r[2]??'').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(c=>{
   const raw=c[2]??'', v=xml(raw.match(/<v>([\s\S]*?)<\/v>/)?.[1]??''), t=attr(c[1],'t');
   const value=t==='e'||t==='s'&&(!/^\d+$/.test(v)||strings[Number(v)]===undefined)
    ?media:t==='inlineStr'?rich(raw):t==='s'?strings[Number(v)]:t==='b'?(v==='1'?'TRUE':v==='0'?'FALSE':media):v;
   return [attr(c[1],'r').replace(/\d+$/,''),value];
  }))])];
 });
}
function normalize(kind,answer,options){
 const a=answer.trim().normalize('NFKC').toUpperCase();
 if(kind==='判断题'){
  if(['正确','对','√','TRUE','是'].includes(a))return ['正确'];
  if(['错误','错','×','✕','✗','FALSE','否'].includes(a))return ['错误'];
  return [];
 }
 if(!/^[A-Z]+(?:[\s,、;]+[A-Z]+)*$/.test(a))return [];
 const keys=[...a.replace(/[\s,、;]/g,'')];
 return keys.every(k=>options.some(o=>o.key===k))&&new Set(keys).size===keys.length?keys.sort():[];
}
export function parseCore(files,{unzip,hash}){
 const questions=[], issues=[], reports=[], identities=new Map(), owning=new Map();
 function load(name,b,source,depth=0){
  const report={name,source,format:(name.match(/\.([^.\/]+)$/)?.[1]??'').toUpperCase(),counts:Object.fromEntries(kinds.map(k=>[k,0])),invalid:0,missing:0,duplicates:0};
  reports.push(report);
  function issue(location,raw,reason,missing=false){report.invalid++;if(missing)report.missing++;issues.push({name,source,location,raw,reason});}
  function add({kind,section,location,number,stem,options,answer,raw}){
   if(stem.includes(media)||answer.includes(media)||options.some(o=>o.text.includes(media)))return issue(location,raw,'存在图像、对象或无法读取的单元格，请核对原文件');
   if(!kinds.includes(kind)||!number||!stem.trim())return issue(location,raw,'缺少明确题型、原编号或题干');
   if(!answer.trim())return issue(location,raw,'缺少标准答案',true);
   if(kind==='判断题'&&options.length&&
      (options.length!==2||new Set(options.map(o=>normalize(kind,o.text,[])[0])).size!==2||options.some(o=>!normalize(kind,o.text,[]).length)))
    return issue(location,raw,'判断题选项与正确／错误不一致');
   if(kind==='判断题')options=['正确','错误'].map(key=>({key,text:key}));
   const keys=normalize(kind,answer,options);
   if(!keys.length||(kind!=='多选题'&&keys.length!==1)||options.length<2||new Set(options.map(o=>o.key)).size!==options.length)return issue(location,raw,'答案或选项与明确标记的题型不符');
   const key=hash([name,section,kind,number]), content=hash([kind,stem,options,keys]);
   if(identities.has(key)){
    const prior=identities.get(key);
    if(prior){questions.splice(questions.indexOf(prior.q),1);prior.report.counts[kind]--;prior.issue(prior.q.location,prior.q.raw,'原编号重复，无法确定身份');identities.set(key,null);}
    return issue(location,raw,'原编号重复，无法确定身份');
   }
   const q={kind,section,location,number,stem,options,answer,keys,raw,name,source,key,content,duplicate:false};
   owning.set(q,report);
   identities.set(key,{q,report,issue});questions.push(q);report.counts[kind]++;
  }
  function readText(input){
   let kind='', part=[], line=0, start=0;
   const flush=()=>{
    if(!part.length)return;
    const raw=part.join('\n'), first=part[0].match(/^\s*(\d+)[.．、)）]\s?(.*)$/), location='第 '+start+' 行';
    if(!first){if(raw.trim())issue(location,raw,'无法识别题目起始编号');part=[];return;}
    const options=[], stem=[first[2]];let answer='', answerFound=false;
    for(const s of part.slice(1)){
     const a=s.match(/^\s*(?:正确答案|标准答案|参考答案|答案)\s*[:：]\s*(.*)$/), o=s.match(/^\s*([A-Z])[.．、)）]\s?(.*)$/);
     if(a){
      if(answerFound){issue(location,raw,'同一题出现多个标准答案，无法确认');part=[];return;}
      answer=a[1];answerFound=true;
     }else if(o){
      if(answerFound){issue(location,raw,'答案后仍有选项，无法确定题目结构');part=[];return;}
      options.push({key:o[1],text:o[2]});
     }
     else if(s.trim()) {if(answerFound){issue(location,raw,'答案后存在未识别内容');part=[];return;}if(options.length) options.at(-1).text+='\n'+s;else stem.push(s);}
    }
    add({kind,section:kind,location,number:first[1],stem:stem.join('\n'),options,answer,raw});part=[];
   };
   for(const s of input.replace(/^\uFEFF/,'').split(/\r?\n/)){
    line++;
    const heading=s.trim().replace(/^#+\s*/,'').match(/^(?:(?:[一二三四五六]|\d+)[、.．]\s*)?(单选题|单项选择题|多选题|多项选择题|判断题)\s*[：:]?$/);
    if(heading){flush();kind=heading[1].replace('项选择','选');continue;}
    if(/^\s*\d+[.．、)）]/.test(s)){flush();start=line;}
    if(!part.length){if(!s.trim())continue;start=line;}
    part.push(s);
   }
   flush();
  }
  try{
   switch(report.format){
    case 'XLSX': {
     const tables=sheets(b,unzip);if(!tables.length)throw Error('没有可读取的工作表');
     for(const [section,rows,hasDrawing] of tables){
      let header;
      for(const [line,row] of rows){
       const values=Object.values(row), location=section+' · 第 '+line+' 行';
       if(!values.some(v=>v.trim()))continue;
       const locations=Object.fromEntries(Object.entries(headers).map(([key,names])=>[key,columnLabels(row,names)]));
       if(locations.stem.length&&locations.number.length){
        const optionCols=Object.entries(row).map(([col,v])=>[col,optionLabel(v)]).filter(([,label])=>label);
        const labels=optionCols.map(([,label])=>label);
        const problems=Object.values(locations).some(cols=>cols.length>1)||new Set(labels).size!==labels.length;
        if(problems){header=null;issue(location,row,'表头存在重名或多个对应列');continue;}
        header={locations,optionCols};continue;
       }
       if(values.filter(v=>v.trim()).every(v=>/^\s*[*＊]?注[：:]/.test(v)))continue;
       if(!header){issue(location,row,'缺少可识别表头');continue;}
       const get=key=>row[header.locations[key][0]]??'';
       const options=header.optionCols.filter(([col])=>row[col]?.trim()).map(([col,key])=>({key,text:row[col]}));
       const sheet=kindLabel(section), explicit=kindLabel(get('kind'));
       if(explicit&&kinds.includes(sheet)&&explicit!==sheet){issue(location,row,'题型列与工作表题型冲突');continue;}
       add({kind:explicit||sheet,section,location,number:get('number').trim(),stem:get('stem'),answer:get('answer'),options,raw:row});
      }
     }
     break;
    }
    case 'TXT':case 'MD':readText(new TextDecoder('utf-8',{fatal:true}).decode(b));break;
    case 'DOCX': {
     const doc=decode(unzip(b).get('word/document.xml'));if(!doc)throw Error('缺少 Word 正文');
     const blocks=[...doc.matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g)];
     if(!blocks.length)throw Error('Word 文档中没有可读取的题目段落');
     readText(blocks.map(p=>{
      const contents=p[1].replace(/<w:(?:del|moveFrom)\b[^>]*>[\s\S]*?<\/w:(?:del|moveFrom)>/g,'');
      return [...contents.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr|drawing|pict|object|sym)\b[^>]*>/g)]
       .map(m=>m[1]!==undefined?xml(m[1]):m[2]==='tab'?'\t':['br','cr'].includes(m[2])?'\n':media).join('');
     }).join('\n'));break;
    }
    case 'ZIP': {
     if(depth)throw Error('不支持嵌套 ZIP');
     const entries=[...unzip(b)].filter(([n])=>formats.test(n)&&!/(^|\/)~\$/.test(n));
     if(!entries.length)throw Error('压缩包中没有支持的题库文件');
     for(const [n,data] of entries)load(name+'/'+n,data,source+'!'+n,1);
     break;
    }
    case 'PDF':throw Error('当前版本无法验证 PDF 的题目结构，请使用可编辑的原始题库');
    default:throw Error('不支持的文件格式');
   }
  }catch(e){issue('文件', '', e.message);}
 }
 for(const f of files)load(f.name,f.data,f.source);
 const seen=new Set();
 for(const question of questions){
  if(seen.has(question.content)){question.duplicate=true;owning.get(question).duplicates++;}
  seen.add(question.content);
 }
 return {questions,issues,reports};
}
