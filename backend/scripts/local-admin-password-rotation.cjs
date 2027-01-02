'use strict';
// Local Windows only. A 64-link one-way renewal chain is independent of the
// database writer password. DPAPI protects both at rest; no owner/API key.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomBytes } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const key = 'FITPOD_ADMIN_PASSWORD_DATABASE_URL';
const chainLength = 64;
const host = 'ep-misty-wind-aop7ebup.c-2.ap-southeast-1.aws.neon.tech';
const role = 'fitpod_admin_password_runtime';
const branch = 'br-green-sunset-ao1gag58';
const backend = path.resolve(__dirname,'..');
const hash = value => createHash('sha256').update(value,'utf8').digest('hex');
const isHex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
function hashChain(seed, steps) {
  if (!isHex(seed) || !Number.isInteger(steps) || steps<0 || steps>chainLength) throw Error('Invalid renewal chain');
  let value=seed;
  for(let i=0;i<steps;i++) value=hash(value);
  return value;
}
function normalize(value) {
  const u=URL.parse(value||'');
  if(!u || !['postgres:','postgresql:'].includes(u.protocol) || u.hostname!==host || u.username!==role
    || !u.password || u.pathname!=='/fitpod_db' || (u.port && u.port!=='5432') || u.hash
    || [...u.searchParams.keys()].some(k=>!['sslmode','channel_binding'].includes(k))) throw Error('Unexpected local writer URL');
  u.search='?sslmode=verify-full&channel_binding=require';
  return u.href;
}
function statePath() {
  if(process.platform!=='win32' || !process.env.LOCALAPPDATA) return null;
  return path.join(process.env.LOCALAPPDATA,'FitPod','admin-password-rotation','state.dpapi');
}
function dpapi(operation,input) {
  if(process.platform!=='win32' || !['Protect','Unprotect'].includes(operation)) throw Error('Windows DPAPI required');
  const code="$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; "+
    "$data=[Convert]::FromBase64String([Console]::In.ReadToEnd()); "+
    "$entropy=[Text.Encoding]::UTF8.GetBytes('FitPod local password rotation v1'); "+
    "[Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::"+operation+
    "($data,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)))";
  const ps=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const r=spawnSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-Command',code],{
    encoding:'utf8',input:Buffer.from(input).toString('base64'),windowsHide:true,timeout:15000,maxBuffer:128*1024
  });
  if(r.status!==0 || !/^[A-Za-z0-9+/=]+$/.test(r.stdout.trim())) throw Error('DPAPI failed');
  return Buffer.from(r.stdout.trim(),'base64');
}
function validateState(s) {
  if(s?.version!==1 || !isHex(s.seed) || s.anchor!==hashChain(s.seed,chainLength)) throw Error('Invalid protected renewal state');
  normalize(s.url);
  if(s.pending!==null) {
    if(!Number.isInteger(s.pending?.remaining)||s.pending.remaining<0||s.pending.remaining>=chainLength) throw Error('Invalid staged renewal');
    normalize(s.pending.url);
  }
  return s;
}
function readState(file) {
  if(!fs.lstatSync(file).isFile()) throw Error('Protected renewal file is not a regular file');
  return validateState(JSON.parse(dpapi('Unprotect',fs.readFileSync(file)).toString('utf8')));
}
function atomicWrite(file,bytes) {
  const temporary=file+'.'+randomBytes(8).toString('hex')+'.tmp';
  try {
    const fd=fs.openSync(temporary,'wx',0o600);
    try {fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);} finally {fs.closeSync(fd);}
    fs.renameSync(temporary,file);
  } finally {if(fs.existsSync(temporary))fs.unlinkSync(temporary);}
}
function writeState(file,s) {
  validateState(s);
  const raw=Buffer.from(JSON.stringify(s));
  const encrypted=dpapi('Protect',raw);
  try {
    if(!dpapi('Unprotect',encrypted).equals(raw))throw Error('Protected state readback failed');
    atomicWrite(file,encrypted);
  } finally {raw.fill(0);}
}
function acquireLock(file) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const lock=file+'.lock';
  for(let attempt=0;attempt<2;attempt++) {
    try {
      const fd=fs.openSync(lock,'wx',0o600);
      try {fs.writeFileSync(fd,String(process.pid));} finally {fs.closeSync(fd);}
      return ()=>{try {if(fs.readFileSync(lock,'utf8')===String(process.pid))fs.unlinkSync(lock);}catch{}};
    } catch(e) {
      if(e.code!=='EEXIST')throw e;
      const contents=fs.readFileSync(lock,'utf8');
      if(!/^\d+$/.test(contents))throw Error('Rotation already running');
      try {process.kill(Number(contents),0);throw Error('Rotation already running');}
      catch(err) {if(err.code!=='ESRCH')throw err;}
      if(fs.readFileSync(lock,'utf8')===contents)fs.unlinkSync(lock);
    }
  }
  throw Error('Rotation already running');
}
function configFile() {
  const file=path.join(backend,'.env');
  if(!fs.lstatSync(file).isFile())throw Error('Environment file is not a regular file');
  const bytes=fs.readFileSync(file);
  const parse=require('dotenv').parse;
  return {file,bytes,config:parse(bytes),parse};
}
function combined(config) {
  return {...config,...process.env};
}
function openWriter(env,url) {
  if(env.NODE_ENV==='production' || env.FITPOD_LOCAL_ADMIN==='false' || env.NODE_TLS_REJECT_UNAUTHORIZED==='0'
    || env.FITPOD_SHARED_DATABASE_TARGET!=='production' || env.FITPOD_ADMIN_SETUP_DATABASE_URL)throw Error('Unsafe development writer settings');
  const {createLocalAdminPasswordWriterPool}=require('../src/shared/db/adminWriterPool');
  const pool=createLocalAdminPasswordWriterPool({...env,[key]:normalize(url),NODE_ENV:'development',
    ADMIN_SESSION_ORIGIN:'https://localhost:5173'},['--local-development']);
  if(!pool)throw Error('Local password writer unavailable');
  return pool;
}
async function connectAndRead(env,url) {
  const pool=openWriter(env,url);
  try {
    const {rows:[check]}=await pool.query("SELECT current_user AS role,current_setting('neon.branch_id',true) AS branch,to_regprocedure('public.fitpod_admin_local_password_rotation_status()') IS NOT NULL AS installed");
    if(check?.role!==role||check.branch!==branch)throw Error('Wrong live writer');
    if(!check.installed)return {pool,status:null};
    const {rows:[status]}=await pool.query('SELECT * FROM public.fitpod_admin_local_password_rotation_status()');
    if(!status)throw Error('No active renewal lease');
    return {pool,status};
  } catch(e){await pool.end().catch(()=>{});throw e;}
}
function validStatus(state,status) {
  return status && Number.isInteger(status.remaining) && status.remaining>=0 && status.remaining<=chainLength
    && status.anchor===hashChain(state.seed,status.remaining)
    && typeof status.due==='boolean' && Number.isFinite(new Date(status.expires_at).getTime());
}
function clearPlaintextWriter(fileInfo,expected) {
  const {file,bytes,config,parse}=fileInfo;
  if(!config[key]) return;
  if(normalize(config[key])!==normalize(expected))throw Error('Unexpected existing credential; leave environment untouched');
  const git=args=>spawnSync('git',args,{cwd:backend,stdio:'ignore'}).status;
  if(git(['check-ignore','-q','--','.env'])!==0 || git(['ls-files','--error-unmatch','--','.env'])!==1)throw Error('Environment must be ignored');
  const original=bytes.toString('utf8');
  if(!Buffer.from(original).equals(bytes))throw Error('Unsupported environment encoding');
  const regex=/^[ \t]*(?:export[ \t]+)?FITPOD_ADMIN_PASSWORD_DATABASE_URL[ \t]*=.*$/gm;
  if([...original.matchAll(regex)].length!==1)throw Error('Unexpected writer variable count');
  const updated=original.replace(regex,()=>key+'=');
  const parsed=parse(updated);
  if(parsed[key]!=='' || Object.entries(config).some(([k,v])=>k!==key&&parsed[k]!==v))throw Error('Unrelated environment change');
  if(!fs.readFileSync(file).equals(bytes))throw Error('Concurrent environment change');
  // This temporary file contains the other existing .env secrets, not the
  // writer credential; verify the exact previously approved local ignore.
  const temporary=path.join(backend,'.env.local-password-'+randomBytes(8).toString('hex')+'.tmp');
  if(git(['check-ignore','-q','--',path.basename(temporary)])!==0)throw Error('Temporary environment file is not ignored');
  try{
    const fd=fs.openSync(temporary,'wx',0o600);
    try{fs.writeFileSync(fd,updated);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
    fs.renameSync(temporary,file);
  }finally{if(fs.existsSync(temporary))fs.unlinkSync(temporary);}
}
async function enroll() {
  const file=statePath();
  if(!file)throw Error('Windows DPAPI required');
  const release=acquireLock(file);
  try {
    const info=configFile();
    const env=combined(info.config);
    let state;
    if(fs.existsSync(file)) state=readState(file);
    else {
      const url=normalize(info.config[key]);
      const {pool,status}=await connectAndRead(env,url);
      try {if(status)throw Error('Database already enrolled; use recovery');} finally {await pool.end();}
      const seed=randomBytes(32).toString('hex');
      state={version:1,seed,anchor:hashChain(seed,chainLength),url,pending:null};
      writeState(file,state);
    }
    if(state.pending)throw Error('Pending rotation requires normal startup recovery');
    const {pool,status}=await connectAndRead(env,state.url);
    try {if(status && !validStatus(state,status))throw Error('Device enrollment differs');}
    finally {await pool.end();}
    // Read back the encrypted state before removing only the plaintext writer.
    if(readState(file).url!==state.url)throw Error('Protected state readback failed');
    clearPlaintextWriter(info,state.url);
    console.log('PASS: Windows-protected device enrollment prepared; plaintext writer removed from .env.');
    console.log('ENROLLMENT_DIGEST='+state.anchor);
  } finally {release();}
}
async function resolvePending(state,file,env,{connect=connectAndRead,save=writeState}={}) {
  let candidate;
  try {candidate=await connect(env,state.pending.url);} catch { /* Try old credential only if staged connection is not available. */ }
  if(candidate) {
    if(!validStatus(state,candidate.status) || candidate.status.remaining!==state.pending.remaining) {
      await candidate.pool.end();throw Error('Unexpected staged credential state');
    }
    state={...state,url:state.pending.url,pending:null};
    try {save(file,state);} catch(e){await candidate.pool.end();throw e;}
    return {state,...candidate};
  }
  const old=await connect(env,state.url);
  if(!validStatus(state,old.status)||old.status.remaining!==state.pending.remaining+1) {
    await old.pool.end();throw Error('Pending rotation requires recovery');
  }
  // The old credential still works and the proof was not consumed. Keep the
  // staged candidate, then attempt the same bounded transaction if still due.
  return {state,...old};
}
// Owns the passed pool until it successfully returns a new/unchanged pool.
async function rotateIfDue(state,pool,status,file,env,{connect=connectAndRead,save=writeState,newPassword=()=>randomBytes(32).toString('base64url')}={}) {
  try {
    if(!validStatus(state,status))throw Error('Device enrollment differs');
    if(!status.due) {
      if(state.pending)throw Error('Unexpected rotation lease');
      return {state,pool,status,rotated:false};
    }
    if(status.remaining<=0)throw Error('Rotation proof chain exhausted');
    if(!state.pending) {
      const url=new URL(state.url);
      url.password=newPassword();
      state={...state,pending:{url:normalize(url.href),remaining:status.remaining-1}};
      save(file,state);
    }
    if(state.pending.remaining!==status.remaining-1)throw Error('Unexpected staged renewal');
    const token=hashChain(state.seed,state.pending.remaining);
    const next=decodeURIComponent(new URL(state.pending.url).password);
    const {rows:[changed]}=await pool.query('SELECT * FROM public.fitpod_admin_local_password_rotate($1,$2)',[token,next]);
    if(changed?.anchor!==token||changed.remaining!==state.pending.remaining)throw Error('Rotation result uncertain');
    await pool.end();pool=null;
    const candidate=await connect(env,state.pending.url);
    pool=candidate.pool;
    if(!validStatus(state,candidate.status)||candidate.status.remaining!==state.pending.remaining||candidate.status.due)throw Error('New credential not verified');
    state={...state,url:state.pending.url,pending:null};
    save(file,state);
    return {state,pool,status:candidate.status,rotated:true};
  }catch(e){if(pool)await pool.end().catch(()=>{});throw e;}
}
async function prepareLocalPasswordWriter() {
  const file=statePath();
  if(!file||!fs.existsSync(file))return;
  let release,pool;
  try {
    const info=configFile();
    const env=combined(info.config);
    // Never rotate on a LAN, test, qualification, disposable or hosted launch.
    const args=process.argv.slice(2);
    const override=args[0]==='--usb'?'usb':args[0]==='--lan'?'lan':args[0]==='--lan-secure'?'lan-secure':undefined;
    const profile=require('../../scripts/read-local-development-profile.cjs').readLocalDevelopmentProfile({env,override});
    if(env.NODE_ENV==='production'||env.NODE_ENV==='test'||env.FITPOD_SHARED_DATABASE_TARGET!=='production'
      ||env.FITPOD_LOCAL_ADMIN==='false'||profile.lan||args.some(x=>!['--usb'].includes(x))) {
      process.env[key]='';return;
    }
    release=acquireLock(file);
    let state=readState(file);
    let status;
    if(state.pending)({state,pool,status}=await resolvePending(state,file,env));
    else ({pool,status}=await connectAndRead(env,state.url));
    if(status) {
      const active=pool;
      pool=null;
      let rotated;
      ({state,pool,status,rotated}=await rotateIfDue(state,active,status,file,env));
      if(rotated)console.log('Local Admin password writer rotated and verified.');
    }
    process.env[key]=state.url;
  } catch(e) {
    // Normal development remains available. Never print driver errors,
    // connection URLs, renewal tokens or plaintext credentials.
    process.env[key]='';
    console.warn('Local Admin password writer unavailable; other development features can continue. Check rotation configuration.');
  } finally {if(pool)await pool.end().catch(()=>{});if(release)release();}
}
module.exports={prepareLocalPasswordWriter,hashChain,normalize,validStatus,validateState,chainLength,resolvePending,rotateIfDue};
if(require.main===module) {
  if(process.argv.includes('--enroll'))enroll().catch(e=>{console.error('Device enrollment failed; no secret printed. '+(typeof e?.code==='string'&&/^[A-Z0-9_]+$/.test(e.code)?e.code:'CHECK_FAILED'));process.exitCode=1;});
  else {console.error('Use --enroll once, then npm run dev.');process.exitCode=1;}
}
