import {openStore,access} from './offline-store.mjs';

const defaultName='我的刷题空间';
const defaults=()=>({name:defaultName,avatar:null,hiddenRounds:[],randomRounds:[]});
let connection;
export function preferences(change){
 connection??=openStore().catch(e=>{connection=null;throw e;});
 return connection.then(db=>access(db,!!change,old=>{
  const state={...defaults(),...old};
  if(change)change(state);
  return {state,result:state};
 },'preferences'));
}

export async function compressAvatar(file){
 if(!file||file.size>25e6)throw Error('请选择不超过 25 MB 的图片');
 const url=URL.createObjectURL(file);
 try{
  const image=new Image();image.src=url;
  await image.decode().catch(()=>{throw Error('本机无法读取这张图片，请选择 JPG 或 PNG');});
  const side=Math.min(image.naturalWidth,image.naturalHeight);
  if(!side)throw Error('图片尺寸无效');
  const canvas=document.createElement('canvas');canvas.width=160;canvas.height=160;
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('当前设备无法处理图片');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,160,160);
  ctx.drawImage(image,(image.naturalWidth-side)/2,(image.naturalHeight-side)/2,side,side,0,0,160,160);
  return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('无法压缩头像')),'image/jpeg',0.84));
 }finally{URL.revokeObjectURL(url);}
}
