// One-time setup, after installing the reviewed password-only database role.
// The credential comes from a private environment variable; never echo it.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const key = 'FITPOD_ADMIN_PASSWORD_DATABASE_URL';
const host = 'ep-misty-wind-aop7ebup.c-2.ap-southeast-1.aws.neon.tech';
const role = 'fitpod_admin_password_runtime';
function normalize(value) {
  const url = URL.parse(value || '');
  if (!url || !['postgresql:','postgres:'].includes(url.protocol) || url.hostname!==host || url.username!==role
    || !url.password || url.pathname!=='/fitpod_db' || (url.port && url.port!=='5432') || url.hash
    || [...url.searchParams.keys()].some(k=>!['sslmode','channel_binding'].includes(k))) {
    throw new Error('Unexpected writer connection target');
  }
  url.search='?sslmode=verify-full&channel_binding=require';
  return url.href;
}
function updateEnv(original, url) {
  const newline=original.includes('\r\n')?'\r\n':'\n';
  const expression=/^[ \t]*(?:export[ \t]+)?FITPOD_ADMIN_PASSWORD_DATABASE_URL[ \t]*=.*$/gm;
  const matches=[...original.matchAll(expression)];
  if(matches.length>1) throw new Error('Duplicate local password writer configuration');
  const line=key+'='+JSON.stringify(url);
  if(matches.length===1) return original.replace(expression,()=>line);
  return original+(original&&!original.endsWith('\n')?newline:'')+line+newline;
}
let stage='credential validation';
async function run() {
  const secret=process.env.FITPOD_LOCAL_PASSWORD_SETUP_URL;
  delete process.env.FITPOD_LOCAL_PASSWORD_SETUP_URL;
  const url=normalize(secret);
  const backend=path.resolve(__dirname,'..');
  const envPath=path.join(backend,'.env');
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0') throw new Error('Verified TLS required');
  stage='ignored environment file check';
  const git=(args)=>spawnSync('git',args,{cwd:backend,stdio:'ignore'}).status;
  if(git(['check-ignore','-q','--','.env'])!==0 || git(['ls-files','--error-unmatch','--','.env'])!==1)
    throw new Error('Refusing to write a tracked or non-ignored .env');
  if(!fs.lstatSync(envPath).isFile()) throw new Error('Environment file must be a regular file');
  const original=fs.readFileSync(envPath);
  const originalText=original.toString('utf8');
  if(!Buffer.from(originalText,'utf8').equals(original)) throw new Error('Unsupported environment encoding');
  stage='existing environment checks';
  const config=require('dotenv').parse(original);
  if(config.FITPOD_ADMIN_SETUP_DATABASE_URL || process.env.FITPOD_ADMIN_SETUP_DATABASE_URL)
    throw new Error('Clear the separate setup writer configuration first');
  const env={...config, [key]:url,NODE_ENV:'development',ADMIN_SESSION_ORIGIN:'https://localhost:5173'};
  const {createLocalAdminPasswordWriterPool}=require('../src/shared/db/adminWriterPool');
  stage='live restricted writer TLS and grants check';
  const writer=createLocalAdminPasswordWriterPool(env,['--local-development']);
  if(!writer) throw new Error('Local password writer not available');
  try {
    // Real connection: BoundClient requires verified TLS and SCRAM-PLUS.
    // The pool's onConnect verifies exact branch, login and ACL boundary.
    const {rows:[r]}=await writer.query("SELECT current_user AS role, current_setting('neon.branch_id',true) AS branch");
    if(r?.role!==role || r?.branch!=='br-green-sunset-ao1gag58') throw new Error('Unexpected live writer');
  } finally { await writer.end(); }
  stage='atomic environment update';
  const updated=updateEnv(originalText,url);
  const parsed=require('dotenv').parse(updated);
  if(parsed[key]!==url || Object.entries(config).some(([k,v])=>k!==key && parsed[k]!==v))
    throw new Error('Unrelated environment change detected');
  if(!fs.readFileSync(envPath).equals(original)) throw new Error('Environment changed concurrently; retry');
  const temp=path.join(backend,'.env.local-password-'+randomBytes(8).toString('hex')+'.tmp');
  try {
    // The temporary name contains a credential: never allow it to be tracked.
    if(git(['check-ignore','-q','--',path.basename(temp)])!==0)
      throw new Error('Temporary credential file is not ignored; add .env.local-password-*.tmp to local git exclude');
    const fd=fs.openSync(temp,'wx',0o600);
    try { fs.writeFileSync(fd,updated); fs.fsyncSync(fd); } finally {fs.closeSync(fd);}
    fs.renameSync(temp,envPath);
  } finally { if(fs.existsSync(temp)) fs.unlinkSync(temp); }
  console.log('PASS: private local password writer configured; unrelated .env entries preserved.');
}
if(process.argv.includes('--self-test')) {
  const good=normalize('postgresql://'+role+':fixture@'+host+'/fitpod_db?sslmode=require&channel_binding=require');
  assert.equal(new URL(good).searchParams.get('sslmode'),'verify-full');
  for(const bad of [good.replace(role,'neondb_owner'),good.replace(host,'example.invalid'),good+'&host=example.invalid',good.replace('/fitpod_db','/other')]) assert.throws(()=>normalize(bad));
  const ini='A=1\r\nB="2"\r\n';
  const changed=updateEnv(ini,good);
  assert(changed.startsWith(ini)); assert.equal(updateEnv(changed,good),changed);
  assert.throws(()=>updateEnv(key+'=a\n'+key+'=b\n',good));
  console.log('PASS: target validation and environment preservation');
} else {
  run().catch(e=>{console.error('Configuration failed at '+stage+'; no credential printed. '+(typeof e?.code==='string'&&/^[A-Z0-9_]+$/.test(e.code)?e.code:'CHECK_FAILED'));process.exitCode=1;});
}
