'use strict';
// Disposable test only. No device password in process arguments, files or logs.
const { execFileSync }=require('node:child_process');
const { join }=require('node:path');
const { setTimeout:delay }=require('node:timers/promises');
const fs=require('node:fs/promises');
const assert=require('node:assert/strict');

module.exports=async function usb({port,password,app,query,wallet}) {
  const adb=join(process.env.LOCALAPPDATA,'Android/Sdk/platform-tools/adb.exe');
  const run=(args,input)=>execFileSync(adb,['-d',...args],{input,stdio:['pipe','pipe','ignore'],timeout:12000}).toString();
  const control=join(__dirname,'wallet106.control');
  const pkg='com.fitpod.customer.dev.usb971';
  const ready=async action=>{
    for(let i=0;i<360;i++){
      const signal=await fs.readFile(control,'utf8').catch(()=>'');
      if(signal.trim()==='stop')throw Error('USB stopped');
      if(signal.trim()===action)return;
      await delay(1000);
    }
    throw Error('USB timeout '+action);
  };
  const signal=async msg=>{console.log('lab USB',msg);await fs.writeFile(control,msg);};
  const before=run(['reverse','--list']);
  if(/tcp:(5297|8196)\b/.test(before)) throw Error('Existing mapping');
  const mappings=[];
  try {
    for(const [device,host] of [[5297,port],[8196,8196]]){
      run(['reverse','--no-rebind','tcp:'+device,'tcp:'+host]);
      mappings.push('tcp:'+device);
    }
    run(['shell','am','start','-W','-a','android.intent.action.VIEW','-d','exp+fitpod://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8196','-p',pkg]);
    await signal('opened');
    await ready('type');
    const xml=run(['exec-out','uiautomator','dump','/dev/tty']);
    const focus=xml.match(/<node [^>]*class="android.widget.EditText"[^>]*focused="true"[^>]*>/)?.[0];
    if(!focus?.includes('package="'+pkg+'"')||!focus.includes('password="true"')||!(focus.includes('text=""')||focus.includes('text="Enter your password"'))||
       !xml.includes('customer@example.org')||!run(['shell','dumpsys','window']).split('\n').some(l=>l.includes('mCurrentFocus')&&l.includes(pkg)))throw Error('USB focus');
    if(!/^[a-f0-9]{48}$/.test(password))throw Error('fixture');
    run(['shell','-T','sh'],'input text '+password+'\n');
    await signal('typed');
    for(const status of ['INACTIVE','ACTIVE']){
      await ready(status);
      await app.locals.usbChange(status);
      assert.equal((await query('SELECT status FROM wallets WHERE id=$1',[wallet])).rows[0].status,status);
      await signal('done-'+status);
    }
    await ready('finish');
  } finally {
    for(const device of mappings)run(['reverse','--remove',device]);
    await signal('closed');
  }
};
