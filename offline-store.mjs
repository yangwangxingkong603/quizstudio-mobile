const dbName='quizstudio-offline';
export function openStore(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(dbName,1);
  request.onupgradeneeded=()=>{request.result.createObjectStore('state');};
  request.onerror=()=>reject(Error('无法打开手机本地数据库：'+request.error?.message));
  request.onblocked=()=>reject(Error('请关闭其他离线版窗口，再重试'));
  request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>db.close();resolve(db);};
 });
}
export function access(db,write,operation,key='main'){
 return new Promise((resolve,reject)=>{
  const t=db.transaction('state',write?'readwrite':'readonly'), s=t.objectStore('state');
  let result, problem;
  const request=s.get(key);
  request.onsuccess=()=>{
   try{const output=operation(request.result);result=output.result;if(write)s.put(output.state,key);}
   catch(e){problem=e;t.abort();}
  };
  t.oncomplete=()=>resolve(result);
  t.onabort=t.onerror=()=>reject(problem||Error(t.error?.name==='QuotaExceededError'?'本机存储空间不足，请先导出备份并清理空间':'手机数据库读写失败：'+(t.error?.message||'事务中止')));
 });
}
