export const kinds=['单选题','多选题','判断题'];
export const formats=/\.(xlsx|docx|txt|md|zip|pdf)$/i;
const decode=x=>x?new TextDecoder().decode(x):'';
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
  return [name,[...data.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)].map(r=>[attr(r[1],'r'),Object.fromEntries([...(r[2]??'').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(c=>{
   const raw=c[2]??'', v=xml(raw.match(/<v>([\s\S]*?)<\/v>/)?.[1]??''), t=attr(c[1],'t');
   return [attr(c[1],'r').replace(/\d+$/,''),t==='inlineStr'?rich(raw):t==='s'?strings[Number(v)]??'':v];
  }))])];
 });
}
function normalize(kind,answer,options){
 const a=answer.trim().toUpperCase();
 if(kind==='判断题'){
  if(['正确','对','√','TRUE','是'].includes(a))return ['正确'];
  if(['错误','错','×','✕','✗','FALSE','否'].includes(a))return ['错误'];
  return [];
 }
 const keys=[...a.replace(/[\s,，、;；]/g,'')];
 return keys.every(k=>options.some(o=>o.key===k))&&new Set(keys).size===keys.length?keys.sort():[];
}
export function parseCore(files,{unzip,hash}){
 const questions=[], issues=[], reports=[], seen=new Set(), identities=new Map();
 function load(name,b,source,depth=0){
  const report={name,source,format:(name.match(/\.([^.\/]+)$/)?.[1]??'').toUpperCase(),counts:Object.fromEntries(kinds.map(k=>[k,0])),invalid:0,missing:0,duplicates:0};
  reports.push(report);
  function issue(location,raw,reason,missing=false){report.invalid++;if(missing)report.missing++;issues.push({name,source,location,raw,reason});}
  function add({kind,section,location,number,stem,options,answer,raw}){
   if(!kinds.includes(kind)||!number||!stem.trim())return issue(location,raw,'缺少明确题型、原编号或题干');
   if(!answer.trim())return issue(location,raw,'缺少标准答案',true);
   if(kind==='判断题')options=['正确','错误'].map(key=>({key,text:key}));
   const keys=normalize(kind,answer,options);
   if(!keys.length||(kind!=='多选题'&&keys.length!==1)||options.length<2||new Set(options.map(o=>o.key)).size!==options.length)return issue(location,raw,'答案或选项与明确标记的题型不符');
   const key=hash([name,section,kind,number]), content=hash([kind,stem,options,keys]);
   if(identities.has(key)){
    const prior=identities.get(key);
    if(prior){questions.splice(questions.indexOf(prior.q),1);prior.report.counts[kind]--;prior.issue(prior.q.location,prior.q.raw,'原编号重复，无法确定身份');identities.set(key,null);}
    return issue(location,raw,'原编号重复，无法确定身份');
   }
   const duplicate=seen.has(content);if(duplicate)report.duplicates++;seen.add(content);
   const q={kind,section,location,number,stem,options,answer,keys,raw,name,source,key,content,duplicate};
   identities.set(key,{q,report,issue});questions.push(q);report.counts[kind]++;
  }
  function readText(input){
   let kind='', part=[], line=0, start=0;
   const flush=()=>{
    if(!part.length)return;
    const raw=part.join('\n'), first=part[0].match(/^\s*(\d+)[.．、)）]\s?(.*)$/), location='第 '+start+' 行';
    if(!first){if(raw.trim())issue(location,raw,'无法识别题目起始编号');part=[];return;}
    const options=[], stem=[first[2]];let answer='';
    for(const s of part.slice(1)){
     const a=s.match(/^\s*(?:正确答案|答案)\s*[:：]\s*(.*)$/), o=s.match(/^\s*([A-Z])[.．、)）]\s?(.*)$/);
     if(a)answer=a[1];else if(o)options.push({key:o[1],text:o[2]});
     else if(s.trim()) {if(answer){issue(location,raw,'答案后存在未识别内容');part=[];return;}if(options.length) options.at(-1).text+='\n'+s;else stem.push(s);}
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
     for(const [section,rows] of tables){
      let header;
      for(const [line,row] of rows){
       const values=Object.values(row), location=section+' · 第 '+line+' 行';
       if(!values.some(v=>v.trim()))continue;
       const column=(row,names)=>Object.keys(row).find(k=>names.includes(row[k].trim()));
       const stemCol=column(row,['题目内容','题干','题目']), numberCol=column(row,['序号','编号','题号']);
       if(stemCol&&numberCol){header=row;continue;}
       if(!header){issue(location,row,'缺少可识别表头');continue;}
       if(values.filter(v=>v.trim()).every(v=>/^\s*[*＊]?注[：:]/.test(v)))continue;
       const get=(...names)=>row[column(header,names)]??'';
       const options=Object.entries(header).map(([col,v])=>[col,v.trim().match(/^(?:选项\s*)?([A-Z])$/)]).filter(([col,m])=>m&&row[col]?.trim()).map(([col,m])=>({key:m[1],text:row[col]}));
       const sheetKind=section.trim().replace('项选择','选');
       const kind=(get('题型').trim()||sheetKind).replace('项选择','选');
       add({kind,section,location,number:get('序号','编号','题号').trim(),stem:get('题目内容','题干','题目'),answer:get('正确答案','标准答案','答案'),options,raw:row});
      }
     }
     break;
    }
    case 'TXT':case 'MD':readText(new TextDecoder('utf-8',{fatal:true}).decode(b));break;
    case 'DOCX': {
     const doc=decode(unzip(b).get('word/document.xml'));if(!doc)throw Error('缺少 Word 正文');
     readText([...doc.matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g)].map(p=>rich(p[1].replace(/<\/?w:t(?=[\s>])/g,m=>m.replace('w:','')))).join('\n'));break;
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
 return {questions,issues,reports};
}
