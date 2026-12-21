// Real Chromium, an isolated data directory and no provider credentials.
const {app,BrowserWindow}=require('electron');
const {mkdtempSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const root=mkdtempSync(join(tmpdir(),'lingjian-ui-'));
app.setPath('userData',root);
app.disableHardwareAcceleration();

async function exercise() {
  const $=id=>document.getElementById(id);
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const wait=async (name,test)=>{
    for(let i=0;i<100;i++){if(test()) return;await pause(45);}
    throw Error(name+' · '+document.body.innerText.slice(-380));
  };
  const click=id=>$(id).click();
  window.confirm=()=>true;
  await wait('boot',()=>!$('workspace-shell').hidden && $('editor').innerText.includes('采购'));
  click('resume-review');
  await wait('review',()=>$('review-batch'));
  document.querySelectorAll('[data-check]').forEach(box=>box.click());
  click('review-batch');
  await wait('batch',()=>$('editor').innerText.includes('15日') && $('editor').innerText.includes('李四') && !$('undo-ai-edit').disabled);
  click('undo-ai-edit');
  await wait('undo',()=>$('editor').innerText.includes('8日') && $('editor').innerText.includes('张三'));
  click('find-button');
  await wait('find',()=>$('find-text'));
  $('find-text').value='采购';$('find-text').dispatchEvent(new Event('input'));$('replace-text').value='设备';
  click('replace-all');
  await wait('replace',()=>!$('modal').open && $('editor').innerText.includes('设备'));
  if($('editor').innerText.includes('采购'))throw Error('replace missed text');
  click('editor-tools');
  await wait('tools',()=>$('tools-brush'));
  $('modal').close();
  click('project-home');
  await wait('home',()=>$('facts-edit'));
  click('facts-edit');
  document.querySelector('[data-field=name]').value='金额';
  document.querySelector('[data-field=value]').value='300元';
  click('fact-save');
  await wait('fact',()=>$('plan-tasks') && document.querySelector('[data-hit]'));
  click('source-view');
  $('source-key').value='预算';$('source-key').dispatchEvent(new Event('input'));
  if(!$('source-results').innerText.includes('L2'))throw Error('source line');
  click('sources-back');click('plan-tasks');
  await wait('plan',()=>$('plan-text'));
  $('plan-text').value='只核对预算'; click('plan-preview');
  await wait('steps',()=>document.querySelectorAll('[data-step]').length===2);
  click('plan-add');
  await wait('queue',()=>$('studio-run-all') && !$('studio-run-all').disabled);
  click('studio-run-all');
  await wait('run',()=>document.querySelectorAll('.task-row[data-status=done]').length===2);
  click('export-button');
  await wait('export',()=>$('preflight')?.innerText.includes('/100'));
  $('style-preset').value='formal';
  document.querySelector('[data-export=docx]').click();
  await wait('download',()=>!$('modal').open);
  return {width:innerWidth,scroll:document.documentElement.scrollWidth};
}
async function main() {
  const {createTestApp}=await import('./http.mjs');
  const server=await createTestApp({dataDir:join(root,'data')});
  let win;
  try {
    const data=server.store.state;
    const doc=data.documents[0];
    const text='采购安排8日由张三负责。采购事项按规定核对。';
    Object.assign(doc,{title:'预算',html:'<h2>日程</h2><p>'+text+'</p><p>金额：200元。</p>',projectId:'project-v07',
      sources:[{id:'s1',name:'测试.txt',text:'测试\n预算200元',enabled:true}],
      review:{summary:'两处调整',changes:[['8日','15日'],['张三','李四']].map(([before,after])=>({before,after,reason:'核对',chapter:'日程',status:'',anchor:{prefix:'',suffix:''}}))}});
    data.projects=[{id:doc.projectId,name:'项目',sources:[]}];
    await server.store.persist();
    win=new BrowserWindow({width:1420,height:900,show:false,webPreferences:{contextIsolation:true,sandbox:true,nodeIntegration:false}});
    const issues=[],downloads=[];
    win.webContents.on('console-message',(_e,details)=>{if(details.level==='error') issues.push(details.message);});
    win.webContents.session.on('will-download',(_e,item)=>{
      downloads.push(item.getFilename());
      item.setSavePath(join(root,'output.docx'));
    });
    await win.loadURL(server.url+'/?lang=zh-CN');
    const result=await win.webContents.executeJavaScript('('+exercise.toString()+')()');
    await new Promise(resolve=>setTimeout(resolve,400));
    if(issues.length || !downloads.some(f=>f.endsWith('.docx')) || result.scroll>result.width) throw Error(JSON.stringify({issues,downloads,result}));
    win.setContentSize(390,800);
    await win.loadURL(server.url+'/?lang=en');
    const narrow=await win.webContents.executeJavaScript(`(async()=>{
      for(let i=0;i<80 && document.getElementById('workspace-shell').hidden;i++)await new Promise(resolve=>setTimeout(resolve,60));
      document.getElementById('project-home').click();
      await new Promise(resolve=>setTimeout(resolve,500));
      return document.documentElement.scrollWidth<=window.innerWidth && !!document.getElementById('plan-tasks');
    })()`);
    if(!narrow || issues.length) throw Error('mobile '+issues.join(','));
    console.log('PASS editor review, undo, replace, dashboard, references, queue, DOCX, 390 px English UI');
  } finally {
    if(win && !win.isDestroyed()) win.destroy();
    await server.close();
  }
}
app.whenReady().then(main).then(()=>app.exit(0)).catch(error=>{console.error(error);app.exit(1);});
