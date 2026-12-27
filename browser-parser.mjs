import {parseCore,formats} from './parser-core.mjs';
export const bytesFrom64=value=>Uint8Array.from(atob(value),x=>x.charCodeAt(0));
export const bytesTo64=bytes=>{
 let result='';
 for(let at=0;at<bytes.length;at+=12288)result+=btoa(String.fromCharCode(...bytes.subarray(at,at+12288)));
 return result;
};
export async function digest(text){
 const result=await crypto.subtle.digest('SHA-256',typeof text==='string'?new TextEncoder().encode(text):text);
 return Array.from(new Uint8Array(result),x=>x.toString(16).padStart(2,'0')).join('');
}
async function zipEntries(bytes,budget){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const u16=n=>view.getUint16(n,true),u32=n=>view.getUint32(n,true), entries=new Map();
 let end=bytes.length-22;
 while(end>=Math.max(0,bytes.length-65557)&&u32(end)!==0x06054b50)end--;
 if(end<0||u32(end)!==0x06054b50)throw Error('ZIP 文件无效');
 let p=u32(end+16);
 for(let i=0,n=u16(end+10);i<n;i++){
  if(i>=2000||u32(p)!==0x02014b50)throw Error('ZIP 目录无效或文件过多');
  const method=u16(p+10),size=u32(p+20), expanded=u32(p+24), len=u16(p+28), off=u32(p+42);
  const name=new TextDecoder().decode(bytes.subarray(p+46,p+46+len));
  p+=46+len+u16(p+30)+u16(p+32);budget.left-=expanded;
  if(budget.left<0||entries.has(name)||u32(off)!==0x04034b50)throw Error('ZIP 文件超限或结构无效');
  const at=off+30+u16(off+26)+u16(off+28), source=bytes.subarray(at,at+size);
  if(source.length!==size||![0,8].includes(method))throw Error('ZIP 条目无效或压缩方法不受支持');
  let output=source;
  if(method===8){
   if(typeof DecompressionStream!=='function')throw Error('此浏览器不支持离线解压，请更新浏览器或使用 TXT、MD');
   const reader=new Blob([source]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
   output=new Uint8Array(expanded);let used=0;
   try{for(;;){const {value,done}=await reader.read();if(done)break;if(used+value.length>expanded)throw Error('ZIP 文件长度不符');output.set(value,used);used+=value.length;}}
   finally{await reader.cancel().catch(()=>{});}
   if(used!==expanded)throw Error('ZIP 文件长度不符');
  }
  if(output.length!==expanded)throw Error('ZIP 文件长度不符');
  entries.set(name,output);
 }
 return entries;
}
export async function parseBrowser(files){
 const prepared=new Map(), budget={left:64*1024*1024};
 async function prepare(name,bytes){
  if(!/\.(zip|docx|xlsx)$/i.test(name))return;
  try{
   const entries=await zipEntries(bytes,budget);prepared.set(bytes,entries);
   if(/\.zip$/i.test(name))for(const [n,b] of entries)if(formats.test(n)&&!/\.zip$/i.test(n))await prepare(n,b);
  }catch(error){prepared.set(bytes,error);}
 }
 for(const f of files)await prepare(f.name,f.data);
 const result=parseCore(files,{hash:JSON.stringify,unzip(bytes){
  const value=prepared.get(bytes);if(value instanceof Error)throw value;if(!value)throw Error('文件无法解压');return value;
 }});
 await Promise.all(result.questions.map(async q=>{[q.key,q.content]=await Promise.all([digest(q.key),digest(q.content)]);}));
 return result;
}
