import {preferences,compressAvatar} from './preferences.mjs';
import {createUpdater,VERSION} from './updates.mjs';
import {DAILY_BANK,dailyId,isDaily,dayFromId,beijingDay,fetchCatalog,fetchDaily} from './ai-daily.mjs';

const offline=document.documentElement.hasAttribute('data-offline');
const localApi=offline?import('./offline-api.mjs'):null;
let profile={name:'我的刷题空间',avatar:null,hiddenRounds:[],randomRounds:[]}, avatarUrl='', versionInfo={current:VERSION,latest:VERSION,status:'正在检查',offer:false};
let profileReady, releaseReady;
async function updateProfile(change){
 const next=await preferences(change);
 if(next.avatar!==profile.avatar){
  if(avatarUrl)URL.revokeObjectURL(avatarUrl);
  avatarUrl=next.avatar?URL.createObjectURL(next.avatar):'';
 }
 profile=next;
}

let packPreview, installPrompt, fileImport, importing=false;
const $=s=>document.querySelector(s), main=$('#main'), taskSelect=$('#tasks');
let dailyCatalog=[],dailyState='正在检查每日题库',dailySync=null;
let task=localStorage.getItem(offline?'quiz-offline-task':'quiz-task')||'', state, game, preview, timer, notification, queue=Promise.resolve(), renderId=0;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const date=x=>x?new Date(x).toLocaleString('zh-CN'):'';
const button=(label,act,cls='',attrs='')=>`<button type="button" class="${cls}" data-act="${act}" ${attrs}>${label}</button>`;
const no=(s)=>`<p class="empty">${s}</p>`;
const idattr=(id)=>`data-id="${esc(id)}"`;
const sync=()=>queue;
function notice(s){$('#notice').textContent=s;clearTimeout(notification);notification=setTimeout(()=>$('#notice').textContent='',4500);}
async function api(route,body={}){
 if(offline)return (await localApi).offlineApi(route,body);
 const response=await fetch('/api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const value=await response.json();if(!response.ok)throw Error(value.error||'操作失败');return value;
}
function saveTask(id){task=id||'';localStorage.setItem(offline?'quiz-offline-task':'quiz-task',task);}
function chooseTasks(){
 const single=document.getElementById('single-task'), multiple=offline||state.tasks.length>1;
 taskSelect.hidden=!multiple;
 single.hidden=multiple;
 single.textContent=state.task?.name||'还没有题库';
 single.title=single.textContent;
 const ordinary=state.tasks.filter(t=>!isDaily(t.id));
 const row=t=>`<option value="${esc(t.id)}" ${t.id===task&&page()!=='daily'?'selected':''}>${esc(t.name)}${t.archived?'（已归档）':''}</option>`;
 const active=state.tasks.find(t=>t.id===task&&isDaily(t.id));
 taskSelect.innerHTML=(offline?`<option value="${DAILY_BANK}" ${page()==='daily'||!state.task?'selected':''}>AI 每日题库</option>`:'')+(active?row(active):'')+ordinary.map(row).join('');
 taskSelect.disabled=!multiple;
}
async function openDaily(day){
 await sync();
 const id=dailyId(day), local=await api('home',{task:id});
 if(!local.tasks.some(t=>t.id===id)){const pack=await fetchDaily(day),entry=dailyCatalog.find(d=>d.date===day);if(entry&&(entry.count!==pack.questions.length||entry.topic!==pack.topic))throw Error('每日题库目录和内容不一致');await api('dailyImport',{pack});}
 saveTask(id);game=null;go('home');
}
function refreshDaily(){
 if(!offline||dailySync)return dailySync;
 dailySync=Promise.resolve().then(async()=>{
  try{
   if(!navigator.onLine)throw Error('离线');
   const catalog=(await fetchCatalog()).filter(x=>x.date<=beijingDay());
   dailyCatalog=catalog;
   const latest=catalog[0];
   if(latest){
    const data=await api('home',{task:dailyId(latest.date)});
    if(!data.tasks.some(t=>t.id===dailyId(latest.date))){
     const pack=await fetchDaily(latest.date);
     if(pack.questions.length!==latest.count||pack.topic!==latest.topic)throw Error('每日题库目录和内容不一致');
     await api('dailyImport',{pack});
    }
    dailyState=latest.date===beijingDay()?'今日题库已准备':'最新已发布：'+latest.date+'；今日题库尚未发布';
   }else dailyState='还没有发布每日题库';
  }catch{dailyState='暂时无法同步 · 仍可练习已下载题库';}
  finally{dailySync=null;if(page()==='daily'||page()==='home')await render();}
 });
 return dailySync;
}
function dailyPage(){
 const local=state.tasks.filter(t=>isDaily(t.id));
 const days=new Map(dailyCatalog.map(d=>[d.date,{...d,local:false}]));
 for(const t of local){const d=dayFromId(t.id);days.set(d,{date:d,topic:days.get(d)?.topic??t.name.split(' · ').slice(2).join(' · '),count:t.total,local:true});}
 const rows=[...days.values()].sort((a,b)=>b.date.localeCompare(a.date));
 return `<h1>AI 每日题库</h1><section class="panel daily-panel"><div class="row spread"><div><h2>每日练习，循序渐进</h2><p class="muted">${esc(dailyState)}</p></div>${button('检查新题','refreshDaily')}</div><p>联网打开应用即可获取新题；学习记录、错题和收藏只保存在本机。</p></section>`+
 (rows.length?rows.map((d,i)=>`<section class="panel daily-panel"><div class="row spread"><div><h3>${esc(d.date)} · ${esc(d.topic)}</h3><span class="muted">${d.count} 道题 · ${d.local?'已下载，可离线练习':'联网获取'}${i===0?' · 最新':''}</span></div>${button(d.local?'打开题库':'下载并打开','openDaily','primary',idattr(d.date))}</div></section>`).join(''):no('还没有已发布或已下载的题库。联网后点「检查新题」。'));
}
function go(page){const value='#'+page;if(location.hash===value)render();else location.hash=value;}
const metrics=entries=>`<div class="grid">${entries.map(([label,value])=>`<div class="metric"><span>${label}</span><strong>${value}</strong></div>`).join('')}</div>`;
const visibleRounds=rounds=>rounds.filter(r=>!profile.hiddenRounds.includes(r.id));
const roundLabel=r=>r.mode==='全部'?((r.shuffle??profile.randomRounds.includes(r.id))?'随机刷题':'全库练习'):r.mode;
const avatar=()=>avatarUrl?`<img class="avatar" src="${avatarUrl}" alt="个人头像">`:`<span class="avatar avatar-default" aria-hidden="true">${esc(Array.from(profile.name)[0]||'我')}</span>`;
function updatePanel(){
 if(!offline)return '';
 const v=versionInfo;
 return `<section class="panel version-panel"><h2>程序更新</h2><p class="muted">当前版本 ${esc(v.current)} · 最新版本 ${esc(v.latest)}</p><p role="status">${esc(v.status)}</p>
 ${v.offer?`<p class="muted">${esc(v.notes)}</p><div class="row">${button('立即更新','applyUpdate','primary')}${button('稍后更新','laterUpdate')}</div>`:''}</section>`;
}
function profilePanel(){
 return `<section class="profile-strip">${avatar()}<strong>${esc(profile.name)}</strong><a href="#profile">编辑资料</a></section>`;
}
function profilePage(){
 return `<h1>个人资料</h1><section class="panel stack"><div class="row">${avatar()}<strong>${esc(profile.name)}</strong></div>
 <label>显示名称<input class="block" type="text" id="profileName" maxlength="32" value="${esc(profile.name)}"></label>
 <div>${button('保存名称','saveName','primary')}</div>
 <label>选择头像（照片或文件）<input class="block" id="avatarFile" type="file" accept="image/*"></label>
 ${profile.avatar?'<div>'+button('移除头像','removeAvatar')+'</div>':''}</section><div id="profile-update">${updatePanel()}</div>`;
}
function recent(rounds,{history=false,hidden=false}={}){
 return rounds.length?rounds.map(r=>`<div class="panel row spread"><div><strong>${roundLabel(r)}</strong> · ${r.answered}/${r.total}<div class="muted">${date(r.completed||r.created)} · ${r.completed?`正确 ${r.correct} 题`:'进行中'}</div></div>
 <div class="row">${hidden?button('恢复','restoreRound','',idattr(r.id)):button(r.completed?'查看':'继续','open','',idattr(r.id))}${history&&!hidden?button('删除','hideRound','danger',idattr(r.id)):''}</div></div>`).join(''):no('还没有学习记录');
}
function historyPage(){
 const all=state.rounds??[], visible=visibleRounds(all), hidden=all.filter(r=>profile.hiddenRounds.includes(r.id));
 return `<h1>学习记录</h1><p class="muted">共 ${visible.length} 轮 · 完成 ${visible.filter(r=>r.completed).length} 轮</p>${recent(visible,{history:true})}
 ${hidden.length?`<details class="panel"><summary>恢复已从列表删除的记录（${hidden.length}）</summary>${recent(hidden,{hidden:true})}</details>`:''}`;
}
function home(){
 const intro=profilePanel()+(offline?`<section class="panel daily-panel"><div class="row spread"><div><h2>AI 每日题库</h2><p class="muted">${esc(dailyState)}</p></div><a class="tile daily-link" href="#daily">进入每日练习</a></div></section>`:'');
 if(!state.task)return intro+`<section class="hero"><h1>随身刷题</h1><p>导入题库，开始第一轮练习。</p><a class="tile" href="#manage">导入题库</a></section><div id="home-update">${updatePanel()}</div>`;
 const {stats,rounds,pending}=state;
 return intro+`<section class="hero"><h1>${esc(state.task.name)}</h1><p>${stats.done} / ${stats.total} 道题已作答</p>
 <div class="row">${button('继续答题','resume')}${button('开始刷题','start')}${button('随机刷题','random')}</div>
 <p class="practice-note">${pending?'开始刷题按题库顺序 · 随机刷题每轮重新排序':'没有待继续的答题任务'}</p></section>`+
 metrics([['题库题数',stats.total],['已完成',stats.done],['累计作答',stats.attempts],['当前错题',stats.wrong],['收藏题',stats.favorites]])+
 '<div class="grid"><a class="tile" href="#wrong">错题本</a><a class="tile" href="#favorites">我的收藏</a><a class="tile" href="#history">学习记录</a><a class="tile" href="#manage">题库管理</a></div><h2>最近练习</h2>'+recent(visibleRounds(rounds).slice(0,3))+`<div id="home-update">${updatePanel()}</div>`;
}
function quiz(){
 const {round:r,item:q}=game;
 const feedback=q.submitted?(q.correct?'正确':'错误 · 正确答案 '+q.answer.join('、')):'';
 const options=q.kind==='填空题'?`<label>请输入答案<input id="fill-answer" type="text" class="block" name="fill-answer" maxlength="250" autocomplete="off" value="${esc(q.selected[0]??'')}" ${q.submitted?'disabled':''}></label>`:q.options.map(o=>`<label class="option"><input type="${q.kind==='多选题'?'checkbox':'radio'}" name="choice" value="${esc(o.key)}" ${q.selected.includes(o.key)?'checked':''} ${q.submitted?'disabled':''}><span>${q.kind==='判断题'?'':esc(o.key)+'.　'}${esc(o.text)}</span></label>`).join('');
 const explanation=q.submitted&&q.explanation?`<details class="panel explanation"><summary>题目解析</summary><p>正确答案：${esc(q.answer.join('、'))}</p><p>${esc(q.explanation)}</p>${(q.references??[]).filter(u=>{try{return new URL(u).protocol==='https:'}catch{return false}}).map((u,i)=>`<p><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">参考资料 ${i+1}</a></p>`).join('')}</details>`:'';
 return `<section class="question"><div class="row spread"><span class="tag">${q.kind}</span><span class="muted">第 ${r.cursor+1} / ${r.total} 题 · 已答 ${r.answered}</span>${button(q.favorite?'★ 已收藏':'☆ 收藏','quizFavorite','',`aria-pressed="${q.favorite}"`)}</div>
 <progress class="track" max="${r.total}" value="${r.answered}"></progress><div class="stem">${esc(q.stem)}</div>
 <div id="options" class="stack">${options}</div>
 <div class="feedback ${q.correct?'good':'bad'}" role="status">${feedback}</div>${explanation}
 <div class="row spread">${button('上一题','previous','',r.cursor===0?'disabled':'')}${q.submitted?'':button('提交答案','answer','primary')}${r.cursor<r.total-1?button('下一题','next'):r.completed?button('本轮报告','report'):button('跳到未答题','unanswered')}</div>
 <details class="panel"><summary>题目来源</summary>${source(q)}</details></section>`;
}
const source=q=>`<p class="muted">${esc(q.source)} · ${esc(q.location)} · 原编号 ${esc(q.number)}</p>`;
function report(){
 const r=game.round, wrong=r.answered-r.correct;
 return `<h1>本轮练习报告</h1><p class="muted">${date(r.completed)}</p>`+
 metrics([['本轮题数',r.total],['正确',r.correct],['错误',wrong],['正确率',(r.correct/r.answered*100).toFixed(1)+'%'],['新增错题',r.newwrong],['新增收藏',r.newfavorites]])+
 `<div class="row">${button('再来一轮','again','primary')}${button('复习本轮错题','roundWrong','',wrong?'':'disabled')}<a href="#home">返回首页</a>${button('回看本轮','review')}</div>`;
}
function listPage(mode,rows,byTime){
 const wrong=mode==='错题';
 return `<h1>${wrong?'错题本':'我的收藏'}</h1><p class="muted">共 ${rows.length} 道题</p><div class="row">${rows.length?button('专项练习','special','primary')+button('随机练习','specialRandom'):''}${wrong&&rows.length?button(byTime?'按错误次数排序':'按最近错误排序','sort'):''}</div>`+
 (rows.length?rows.map(q=>`<article class="panel"><h3 class="stem">${esc(q.stem)}</h3>${source(q)}${wrong?`<p class="muted">答错 ${q.count} 次 · ${date(q.last)}</p>`:''}
 <details><summary>选项、正确答案与作答记录</summary>${q.options.map(o=>`<p class="option">${esc(o.key)}　${esc(o.text)}</p>`).join('')}<p>正确答案　${esc(q.answer)}</p>${q.explanation?`<p>题目解析：${esc(q.explanation)}</p>`:''}${q.history.map(a=>`<p class="muted">${date(a.created)} · ${esc(a.selected.join('、'))} · ${a.correct?'正确':'错误'}</p>`).join('')}</details>
 <div class="row">${button('重新作答','single','',idattr(q.id))}${button(wrong?'移出错题本':'取消收藏',wrong?'removeWrong':'unfavorite','danger',idattr(q.id))}</div></article>`).join(''):no('这里暂时没有题目'));
}
function compactQuestion(q){
 return `<div class="stem">${esc(q.stem)}</div>${q.options.map(o=>`<p class="option">${esc(o.key)}　${esc(o.text)}</p>`).join('')}<p>标准答案　${esc(q.answer)}</p>${source(q)}`;
}
function previewPanel(){
 if(!preview)return '';
 const p=preview;
 return `<section class="panel"><h2>导入预览</h2>${p.reports.map(f=>`<p><strong>${esc(f.name)}</strong> · ${f.format}<br><span class="muted">识别 ${Object.values(f.counts).reduce((a,b)=>a+b,0)} · ${Object.entries(f.counts).map(([k,n])=>k+' '+n).join(' · ')} · 异常 ${f.invalid} · 缺答案 ${f.missing} · 重复 ${f.duplicates}</span></p>`).join('')}
 ${p.issues.length?`<details><summary>异常题目（${p.issues.length}）</summary>${p.issues.map(i=>`<p>${esc(i.name)} · ${esc(i.location)} · ${esc(i.reason)}</p><pre>${esc(typeof i.raw==='string'?i.raw:JSON.stringify(i.raw,null,2))}</pre>`).join('')}</details>`:''}
 ${p.changes.length?`<h3>版本差异</h3><p>${['新增','修改','删除','未变化'].map(s=>s+' '+p.changes.filter(c=>c.state===s).length).join(' · ')}</p>${p.changes.filter(c=>c.state!=='未变化').map(c=>`<details><summary>${c.state} · ${esc((c.question||c.previous).location)} · 原编号 ${esc((c.question||c.previous).number)}</summary>${c.previous?'<h3>旧版</h3>'+compactQuestion(c.previous):''}${c.question?'<h3>新版</h3>'+compactQuestion(c.question):''}</details>`).join('')}<p><label><input type="checkbox" id="reviewed"> 我已核对修改项中的原题对应关系</label></p>`:''}
 <details ${p.questions.some(q=>q.duplicate)?'open':''}><summary>重复题目提示</summary>${p.questions.filter(q=>q.duplicate).map(q=>`<p>${esc(q.name)} · ${esc(q.location)} · 原编号 ${esc(q.number)} · ${esc(q.stem)}</p>`).join('')||'<p>没有重复题目</p>'}</details>
 ${p.questions.length?`<details><summary>查看题目与原编号（${p.questions.length}）</summary>${p.questions.map(q=>`<details><summary>${esc(q.kind)} · ${esc(q.number)} · ${esc(q.stem.slice(0,70))}</summary>${compactQuestion(q)}</details>`).join('')}</details>`:''}
 <div class="row">${p.updating?'':'<input type="text" id="taskName" placeholder="任务名称（可选）">'}${button('确认导入','commit','primary',p.questions.length?'':'disabled')}${button('取消导入','cancel')}</div></section>`;
}
function packPanel(){
 const p=packPreview;
 return `<section class="panel stack"><h2>跨设备迁移</h2>
 <p class="muted">数据包包含题库和学习进度。换设备后，在同一入口选择该文件并预览合并。建议定期保存一份到设备外。</p>
 <div class="row">${button('导出全部数据包','packExport','primary')}${offline?button('安装到手机','installOffline'):''}</div>
 <label>选择 .quizpack 数据包<input class="block" id="packFile" type="file"></label>
 <div>${button('预览数据包','packPreview')}</div>
 ${p?`<div class="panel"><h3>迁移预览</h3>
 <p>新增任务 ${p.additions.tasks} · 已有任务 ${p.existingTasks} · 新增题目 ${p.additions.questions} · 新增答题 ${p.additions.answers}</p>
 <p>传入新增收藏 ${p.differences.favoritesAdded} · 仅本机有的收藏 ${p.differences.favoritesRemoved} · 新增错题 ${p.additions.wrong} · 错题差异 ${p.differences.wrong}</p>
 <p>原始文件新增 ${p.additions.source_files} · 记录差异 ${p.conflicts.length} · 分开保留的答题 ${p.conflicts.filter(x=>x.retained).length}</p>
 ${p.conflicts.some(x=>x.blocking)?'<p class="bad">数据包存在无法自动匹配的记录。当前数据已保留，请保存两台设备的备份。</p>':''}
 <label>差异处理 <select id="packChoice"><option value="union">并集保留收藏，其他差异以本机为准</option><option value="local">冲突及已有题目的收藏以本机为准</option><option value="incoming">冲突及已有任务的收藏以传入数据为准</option></select></label>
 <div class="row">${button('确认备份并合并','packCommit','primary',p.conflicts.some(x=>x.blocking)?'disabled':'')}${button('取消','packCancel')}</div></div>`:''}
 </section>`;
}
function importFeedback(){
 const x=fileImport;
 if(!x)return '';
 const issues=x.issues??[];
 return `<p role="status" class="${x.error?'bad':'muted'}">${esc(x.message)}</p>
 ${x.totals?`<p>共 ${x.total} 道 · 单选 ${x.totals['单选题']} · 多选 ${x.totals['多选题']} · 判断 ${x.totals['判断题']} · 异常 ${issues.length}</p>`:''}
 ${issues.length?`<details><summary>查看未导入的异常（${issues.length}）</summary>${issues.map(i=>`<p>${esc(i.name)} · ${esc(i.location)} · ${esc(i.reason)}</p>`).join('')}</details>`:''}`;
}
function manageMobile(){
 const t=state.task;
 return `<h1>题库管理</h1><section class="panel stack"><h2>添加题库文件</h2>
 <p class="muted">微信收到题库后，请先选择存储到文件，然后在这里添加题库文件。</p>
 <label class="file-action">添加题库文件<input id="files" type="file" multiple aria-label="添加题库文件" ${importing?'disabled':''}></label>
 <div id="file-import-status" aria-live="polite">${importFeedback()}</div></section>
 <section class="panel"><h2>已导入题库</h2>
 ${state.tasks.some(x=>!isDaily(x.id))?state.tasks.filter(x=>!isDaily(x.id)).map(x=>`<div class="row spread library-row"><div><strong>${esc(x.name)}</strong><div class="muted">${x.total} 道题${x.archived?' · 已归档':''}</div></div>
 ${x.id===t?.id?'<span class="tag">当前题库</span>':button('切换','switchTask','',idattr(x.id))}</div>`).join(''):no('还没有导入题库')}
 </section><p><a href="#daily">管理 AI 每日题库</a></p>${t&&!isDaily(t.id)?`<section class="panel"><h2>当前题库</h2><div class="row">${button('重命名','rename')}${button(t.archived?'恢复题库':'归档','archive')}${button('删除题库','delete','danger')}</div></section>`:''}`;
}
async function fileStage(message,details={}){
 fileImport={message,...details};
 const status=document.getElementById('file-import-status');
 if(status)status.innerHTML=importFeedback();
 await new Promise(resolve=>setTimeout(resolve,0));
}
async function importFiles(input){
 const files=[...input.files];input.value='';
 if(!files.length||importing)return;
 importing=true;input.disabled=true;
 let token,resultDetails={};
 try{
  if(files.length>150||files.reduce((n,f)=>n+f.size,0)>32e6)throw Error('最多选择 150 个文件，合计不超过 32 MB');
  await fileStage('正在读取文件');
  const buffers=await Promise.all(files.map(file=>new Promise((resolve,reject)=>{
   const reader=new FileReader();reader.onerror=()=>reject(Error('无法读取 '+file.name));reader.onload=()=>resolve({name:file.name,data:reader.result.split(',')[1]});
   reader.readAsDataURL(file);
  })));
  await fileStage('正在解析题目');
  const result=await api('preview',{files:buffers});token=result.token;
  await fileStage('正在校验答案');
  const totals={'单选题':0,'多选题':0,'判断题':0};
  for(const q of result.questions)totals[q.kind]++;
  const total=result.questions.length, name=files[0].name;
  resultDetails={totals,total,issues:result.issues};
  if(!total)throw Error(result.issues[0]?.reason||'文件中没有可识别、可判题的题目');
  await fileStage('正在保存题库');
  const saved=await api('import',{token,name});token=null;
  await fileStage('导入成功 · '+name,resultDetails);
  if(page()==='manage'){
   saveTask(saved.id);
   await render();
  }else notice('已导入 '+total+' 道题');
 }catch(error){
  if(token)await api('cancel',{token}).catch(()=>{});
  await fileStage('导入失败 · '+error.message,{...resultDetails,error:true});
  if(page()!=='manage')notice(fileImport.message);
 }finally{
  importing=false;
  const picker=document.getElementById('files');if(picker)picker.disabled=false;
 }
}
async function switchTask(id){
 if(id===DAILY_BANK){go('daily');return;}
 if(id===task){if(page()==='daily')go('home');return;}
 if(!state.tasks.some(x=>x.id===id))return;
 clearTimeout(timer);
 const wasPending=!!state.pending||page()==='quiz'&&!game?.round.completed;
 await sync();
 if(preview)await api('cancel',{token:preview.token}).catch(()=>{});
 preview=null;saveTask(id);game=null;
 go(page()==='manage'?'manage':'home');
 if(wasPending)notice('已切换题库，原题库进度已保留');
}
function manage(backups){
 const t=state.task;
 return `<h1>题库管理</h1>${offline?'<p class="muted">手机独立版 · 题库和学习记录保存在此设备</p>':'<p><a href="/offline/">打开手机独立版</a></p>'}<section class="panel stack"><h2>导入题库</h2>
 <p class="muted">微信收到题库后，请先选择存储到文件，然后在这里添加题库文件。</p>
 <label class="file-action">添加题库文件<input id="files" type="file" multiple aria-label="添加题库文件"></label>
 ${offline?'':`<label>服务器路径<input class="block" type="text" id="path" value="${esc(state.roots[0]||'')}" placeholder="已授权的目录或文件"></label>`}
 ${t?`<label><input type="checkbox" id="update"> 更新当前任务 · ${esc(t.name)}</label>`:''}
 <div class="row">${button('预览上传文件','upload','primary')}${offline?'':button('扫描服务器路径','scan')}</div></section>${previewPanel()}
 ${t?`<section class="panel"><h2>当前任务</h2><p>${esc(t.name)}${t.archived?' · 已归档':''}</p><div class="row">${button('重命名','rename')}${button(t.archived?'恢复任务':'归档','archive')}${button('导出题库','bank')}${button('导出学习记录','records')}${button('删除任务','delete','danger')}</div></section>
 <section class="panel"><h2>导入历史</h2>${state.imports.map(i=>`<details><summary>${date(i.created)} · ${i.report.files.length} 个文件</summary><pre>${esc(JSON.stringify(i.report,null,2))}</pre></details>`).join('')}</section>`:''}
 ${packPanel()}<section class="panel"><h2>备份与恢复</h2><div class="row">${button('创建备份','backup')}${backups.length?`<select id="backups" aria-label="选择备份">${backups.map(n=>`<option>${esc(n)}</option>`).join('')}</select>${button('恢复备份','restore')}`:''}</div></section>`;
}
const page=()=>location.hash.slice(1).split('/')[0]||'home';
const setGame=g=>{game=g;go('quiz/'+g.round.id);};
async function render(){
 const rid=++renderId;
 clearTimeout(timer);
 try{
  const current=page();
  profileReady??=updateProfile().catch(e=>{notice(e.message);profileReady=null;});
  await profileReady;
  if(offline){
   releaseReady??=api('prepareUpdate',{version:VERSION}).catch(e=>notice('升级前备份未能保存：'+e.message));
   await releaseReady;
  }
  state=await api('home',{task});
  if(rid!==renderId)return;
  saveTask(state.task?.id);chooseTasks();
  document.querySelectorAll('nav a').forEach(a=>new URL(a.href).hash==='#'+current?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
  let html;
  if(current==='profile')html=profilePage();
  else if(current==='history')html=historyPage();
  else if(current==='daily'&&offline)html=dailyPage();
  else if(current==='manage')html=offline?manageMobile():manage(await api('backups'));
  else if(current==='quiz'||current==='report'){
   const id=location.hash.split('/')[1];if(!id){go('home');return;}
   const g=await api('round',{id});if(rid!==renderId)return;
   game=g;if(game.round.task!==task){saveTask(game.round.task);chooseTasks();}
   html=current==='report'&&g.round.completed?report():quiz();
  }else if(!state.task)html=home();
  else if(['wrong','favorites'].includes(current)){
   const mode=current==='wrong'?'错题':'收藏', byTime=location.hash.endsWith('/time');
   html=listPage(mode,await api('list',{task,mode,byTime}),byTime);
  }else html=home();
  if(rid===renderId)main.innerHTML=html;
 }catch(e){if(rid===renderId)main.innerHTML=`<section class="panel"><h1>无法加载</h1><p>${esc(e.message)}</p><p>请确认 QuizStudio 已启动并能连接服务器。</p>${button('重试','retry')}</section>`;}
}
function currentSelected(){const fill=main.querySelector('#fill-answer');if(fill)return fill.value.trim()?[fill.value]:[];return [...main.querySelectorAll('#options input:checked')].map(x=>x.value);}
async function move(pos){await sync();const g=game;const next=await api('move',{id:g.round.id,pos});if(page()!=='quiz'||game!==g)return;game=next;main.innerHTML=quiz();}
async function forward(){
 const r=game.round;
 if(r.completed)return go('report/'+r.id);
 if(game.advance!==null&&game.advance!==undefined)return move(game.advance);
 if(r.cursor+1<r.total)return move(r.cursor+1);
 return jump();
}
async function jump(){
 const r=game.round;
 for(let i=0;i<r.total;i++){
  await move(i);
  if(!game.item.submitted)return;
 }
}
function download(name,data){
 const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
const mode=()=>page()==='wrong'?'错题':'收藏';
async function start(mode,extra={}){
 const g=await api('start',{task,mode,...extra});
 setGame(g);
}
async function doAction(a,el){
 const id=el.dataset.id, r=game?.round;
 switch(a){
 case 'retry':return render();
 case 'refreshDaily':return refreshDaily();
 case 'openDaily':return openDaily(id);
 case 'saveName':{
  const name=$('#profileName').value.trim();
  await updateProfile(data=>{data.name=name||'我的刷题空间';});notice('显示名称已保存');return render();
 }
 case 'removeAvatar':await updateProfile(data=>{data.avatar=null;});notice('已恢复默认头像');return render();
 case 'hideRound':{
  if(!state.rounds.some(round=>round.id===id))throw Error('找不到记录');
  if(!confirm('从学习记录列表删除这一条？本轮作答、错题和收藏会保留，可在学习记录底部恢复显示。'))return;
  await updateProfile(data=>{if(!data.hiddenRounds.includes(id))data.hiddenRounds.push(id);});
  notice('已从学习记录列表删除');return render();
 }
 case 'restoreRound':await updateProfile(data=>{data.hiddenRounds=data.hiddenRounds.filter(value=>value!==id);});return render();
 case 'applyUpdate':return updater.update();
 case 'laterUpdate':return updater.later();
 case 'resume':{
  if(!task){notice('没有待继续的答题任务');return;}
  await sync();setGame(await api('resume',{task}));return;
 }
 case 'switchTask':return switchTask(id);
 case 'start':return start('全部');
 case 'random':return start('全部',{shuffle:true});
 case 'open':{
  const record=state.rounds.find(x=>x.id===id);
  if(!record)throw Error('找不到学习记录');
  if(record.completed)return go('report/'+id);
  await sync();setGame(await api('resume',{task,id}));return;
 }
 case 'previous':return move(r.cursor-1);
 case 'next':
  if(!game.item.submitted){notice('此题尚未作答');return;}
  return r.completed?go('report/'+r.id):move(game.advance??r.cursor+1);
 case 'unanswered':
  if(!game.item.submitted){notice('此题尚未作答');return;}
  return game.advance==null?jump():move(game.advance);
 case 'report':return go('report/'+r.id);
 case 'review':return go('quiz/'+r.id);
 case 'again':return start(r.mode==='本轮错题'?'全部':r.mode,{shuffle:r.shuffle??profile.randomRounds.includes(r.id)});
 case 'roundWrong':return start('本轮错题',{previous:r.id});
 case 'quizFavorite':{
  const q=game.item;await api('favorite',{question:q.id,on:!q.favorite,round:r.id});
  q.favorite=!q.favorite;
  el.textContent=q.favorite?'★ 已收藏':'☆ 收藏';el.setAttribute('aria-pressed',q.favorite);return;
 }
 case 'answer':{
  const selected=currentSelected();if(!selected.length)throw Error('请先选择答案');
  await sync();const g=await api('answer',{id:r.id,pos:r.cursor,selected});
  if(page()!=='quiz'||game?.round.id!==r.id)return;
  if(g.repeated){return render();}
  game=g;main.innerHTML=quiz();
  if(!g.item.explanation)timer=setTimeout(()=>{if(page()==='quiz'&&game===g)forward().catch(e=>notice(e.message));},g.correct?650:2400);return;
 }
 case 'special':return start(mode());
 case 'specialRandom':return start(mode(),{shuffle:true});
 case 'sort':return go(location.hash.endsWith('/time')?'wrong':'wrong/time');
 case 'single':return start(mode(),{single:id});
 case 'removeWrong':await api('removeWrong',{question:id});return render();
 case 'unfavorite':await api('favorite',{question:id,on:false});return render();
 case 'scan':case 'upload':{
  const updating=$('#update')?.checked, body={task:updating?task:null};
  if(a==='scan'){body.path=$('#path').value.trim();if(!body.path)throw Error('请输入服务器路径');}
  else{
   const files=[...$('#files').files];
   if(!files.length||files.length>150||files.reduce((n,f)=>n+f.size,0)>32e6)throw Error('请选择文件，最多 150 个、合计 32 MB');
   body.files=await Promise.all(files.map(f=>new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onerror=reject;reader.onload=()=>resolve({name:f.name,data:reader.result.split(',')[1]});reader.readAsDataURL(f);
   })));
  }
  if(preview)await api('cancel',{token:preview.token});
  preview={...await api('preview',body),updating};await render();$('.panel:has(#taskName), .panel:has(#reviewed)')?.scrollIntoView({block:'start'});return;
 }
 case 'cancel':await api('cancel',{token:preview.token});preview=null;return render();
 case 'commit':{
  const result=await api('import',{token:preview.token,name:$('#taskName')?.value,reviewed:$('#reviewed')?.checked});
  preview=null;saveTask(result.id);notice('题库导入完成');return go('home');
 }
 case 'rename':{
  const name=prompt('输入新的任务名称',state.task.name);
  if(name?.trim()){await api('rename',{task,name});return render();}return;
 }
 case 'archive':await api('archive',{task,archived:!state.task.archived});return render();
 case 'delete':{
  const name=prompt('删除任务前会自动创建备份。请输入任务全名确认');
  if(name===null)return;
  await api('delete',{task,confirm:name});saveTask('');notice('任务已删除，备份已保存');return render();
 }
 case 'bank':case 'records':download(state.task.name+(a==='bank'?'-题库.json':'-学习记录.json'),await api('export',{task,type:a}));return;
 case 'packExport':{
  const pack=await api('packExport');
  const name='QuizStudio-'+new Date().toISOString().slice(0,10)+'.quizpack';
  if(offline&&navigator.canShare){
   const file=new File([JSON.stringify(pack)],name,{type:'application/json'});
   if(navigator.canShare({files:[file]})){
    try{await navigator.share({files:[file]});return;}
    catch(e){if(e.name==='AbortError')return;}
   }
  }
  download(name,pack);return;
 }
 case 'packPreview':{
  const file=$('#packFile').files[0];if(!file||file.size>100e6)throw Error('请选择不超过 100 MB 的数据包');
  let pack;try{pack=JSON.parse(await file.text());}catch{throw Error('无法读取此数据包');}
  if(packPreview)await api('packCancel',{token:packPreview.token});
  packPreview=await api('packPreview',{pack});return render();
 }
 case 'packCancel':await api('packCancel',{token:packPreview.token});packPreview=null;return render();
 case 'packCommit':{
  const result=await api('packCommit',{token:packPreview.token,choice:$('#packChoice').value});
  packPreview=null;notice('已合并，合并前备份 '+result.name);return render();
 }
 case 'installOffline':{
  if(!isSecureContext){notice('安装需要受信任的 HTTPS。请使用手机独立版安装地址。');return;}
  navigator.storage?.persist?.().catch(()=>{});
  if(installPrompt){await installPrompt.prompt();installPrompt=null;return;}
  notice('请用浏览器菜单的「安装应用」。iPhone 使用 Safari 分享菜单中的「添加到主屏幕」。');return;
 }
 case 'backup':{const b=await api('backup');notice('已保存 '+b.name);return render();}
 case 'restore':{
  const name=$('#backups').value;
  if(!confirm('恢复会将系统切换到所选备份。当前数据库会先备份。继续恢复？'))return;
  const result=await api('restore',{name,confirm:true});preview=null;notice('已恢复。恢复前备份 '+result.protectedBackup);return render();
 }
 }
}
let busy=false;
main.addEventListener('click',async event=>{
 const el=event.target.closest('button[data-act]');if(!el||busy)return;
 if(el.dataset.act!=='quizFavorite')clearTimeout(timer);
 busy=true;el.disabled=true;
 try{await doAction(el.dataset.act,el);}catch(e){notice(e.message);}finally{busy=false;if(el.isConnected)el.disabled=false;}
});
main.addEventListener('change',async event=>{
 if(offline&&event.target.id==='files'){await importFiles(event.target);return;}
 if(event.target.id==='avatarFile'){
  const file=event.target.files[0];if(!file)return;
  event.target.disabled=true;
  try{const avatar=await compressAvatar(file);await updateProfile(data=>{data.avatar=avatar;});notice('头像已保存');await render();}
  catch(error){notice(error.message);}
  finally{event.target.disabled=false;}
  return;
 }
 if(!['choice','fill-answer'].includes(event.target.name)||!game||game.item.submitted)return;
 const {id,cursor:pos}=game.round, selected=currentSelected();game.item.selected=selected;
 queue=queue.catch(()=>{}).then(()=>api('draft',{id,pos,selected})).catch(e=>notice(e.message));
});
main.addEventListener('input',event=>{
 if(event.target.name!=='fill-answer'||!game||game.item.submitted)return;
 const {id,cursor:pos}=game.round,selected=currentSelected();game.item.selected=selected;
 queue=queue.catch(()=>{}).then(()=>api('draft',{id,pos,selected})).catch(e=>notice(e.message));
});
taskSelect.addEventListener('change',()=>switchTask(taskSelect.value).catch(e=>notice(e.message)));
window.addEventListener('hashchange',render);
const updater=offline?createUpdater({
 state:value=>{
  versionInfo=value;
  const host=document.getElementById('home-update')||document.getElementById('profile-update');
  if(host)host.innerHTML=updatePanel();
 },
 ready:()=>{const status=document.getElementById('offline-ready');if(status)status.textContent='离线资源已准备';},
 beforeUpdate:async version=>{await sync();await api('prepareUpdate',{version});}
}):null;
if(offline){
 addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;});
 updater.connect().catch(e=>notice('离线资源缓存失败：'+e.message));
 addEventListener('online',refreshDaily);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refreshDaily();});
}else if(isSecureContext&&'serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(console.error);
render().then(()=>{if(offline)refreshDaily();});
