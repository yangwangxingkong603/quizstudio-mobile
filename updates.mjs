export const VERSION='1.3.0';
const versionUrl=new URL('./version.json',import.meta.url);
const newer=(a,b)=>{
 const parts=value=>value.split('.').map(Number);
 const left=parts(a),right=parts(b);
 for(let i=0;i<3;i++)if(left[i]!==right[i])return left[i]>right[i];
 return false;
};
export function createUpdater({state,ready,beforeUpdate}){
 const base=new URL('./',location.href);
 const workerFor=version=>new URL('sw-'+version+'.js',base);
 const options={scope:base.pathname,updateViaCache:'none'};
 let registration,available=null,dismissed='',updatePending=false;
 const emit=(status,extra={})=>state({current:VERSION,latest:available?.version||VERSION,status,notes:available?.notes||'',offer:!!available&&newer(available.version,VERSION)&&dismissed!==available.version,...extra});
 async function detect(){
  if(updatePending)return;
  if(!navigator.onLine){emit('离线 · 使用已缓存版本');return;}
  try{
   const response=await fetch(versionUrl,{cache:'no-store',signal:AbortSignal.timeout(6500)});
   if(!response.ok)throw Error('版本检查失败');
   const next=await response.json();
   if(typeof next.version!=='string'||!/^\d+\.\d+\.\d+$/.test(next.version)||typeof next.notes!=='string')throw Error('版本说明格式无效');
   available=next;
   emit(newer(next.version,VERSION)?'有新版本可用':'已是最新版本');
  }catch{emit('暂时无法检查更新 · 可继续使用');}
 }
 function readyNow(){const current=navigator.serviceWorker.controller?.scriptURL;if(current&&registration?.scope===base.href&&(current===new URL('sw.js',base).href||current===registration.active?.scriptURL))ready();}
 async function connect(){
  if(!isSecureContext||!('serviceWorker' in navigator)){emit('当前访问方式无法缓存离线资源');return;}
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
   readyNow();
   if(updatePending)location.reload();
  });
  const prior=await navigator.serviceWorker.getRegistration(base.href).catch(()=>null);
  registration=prior?.scope===base.href?prior:await navigator.serviceWorker.register(workerFor(VERSION),options);
  readyNow();await detect();
  addEventListener('online',detect);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')detect();});
 }
 async function update(){
  if(updatePending)return;
  if(!navigator.onLine||!registration)throw Error('请联网后再更新');
  emit('正在备份本机学习数据',{offer:false});
  await beforeUpdate(available?.version||VERSION);
  updatePending=true;
  emit('正在下载并校验新版资源',{offer:false});
  try{
   const target=workerFor(available.version);
   if(registration.waiting?.scriptURL!==target.href)registration=await navigator.serviceWorker.register(target,options);
   const candidate=[registration.waiting,registration.installing].find(worker=>worker?.scriptURL===target.href);
   if(registration.active?.scriptURL===target.href){location.reload();return;}
   if(!candidate)throw Error('新版资源暂未就绪，请稍后重试');
   if(candidate.state!=='installed'){
    await new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>finish(Error('下载超时，请稍后重试')),35000);
     function finish(error){clearTimeout(timer);candidate.removeEventListener('statechange',check);if(error)reject(error);else resolve();}
     function check(){if(candidate.state==='installed')finish();else if(candidate.state==='redundant')finish(Error('新版资源缓存失败'));}
     candidate.addEventListener('statechange',check);check();
    });
   }
   candidate.postMessage({type:'QUIZSTUDIO_ACTIVATE'});
   setTimeout(()=>{if(updatePending){updatePending=false;emit('未能切换版本 · 可重试');}},12000);
  }catch(error){updatePending=false;emit('更新失败 · 可继续使用当前版本');throw error;}
 }
 return {connect,detect,update,later(){dismissed=available?.version||'';emit('已推迟更新');}};
}
