const test = require('node:test');
const assert = require('node:assert/strict');
const { load, find } = require('./helpers/groupBookingApiRender');
const React = require('react');

const flush = () => new Promise(resolve => setImmediate(resolve));
test('Booking Details ignores missing, mismatched and ambiguous authorization, then recovers via status only', async t => {
  const slots = [], paths = [];
  let cursor = 0, mount, response, offline;
  const hooks = {
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }];
    },
    useRef(initial) { return slots[cursor++] ??= { current:initial }; },
    useEffect(fn) { mount ??= fn; },
  };
  const now = Date.now();
  const base = {demo:true,provider:'MOCK',bookingId:'b',now,start:now-500,end:now+60000,state:'ACTIVE'};
  response = base;
  const api = {async get(path) {
    paths.push(path);
    if (offline) throw Error();
    return {data:{data:response}};
  }};
  const {useDemoPass} = load('features/booking/useDemoPass.js', {react:hooks,'../../services/api/apiClient':api});
  function render(){ cursor=0; return useDemoPass('b',{includeHistory:false}); }
  assert.equal(render().active,false);
  t.after(mount());
  await flush();
  const session=slots.find(item=>item?.current?.read).current;
  assert.equal(render().state,'ACCESS_FAILED');
  for (const change of [{credentialAvailable:'true'},{bookingId:'other'},{provider:'UNKNOWN'},{start:now+1}]) {
    response={...base,credentialAvailable:true,...change};
    await session.read();
    assert.equal(render().active,false);
  }
  response={...base,credentialAvailable:true};
  await session.read();
  assert.equal(render().active,true);
  offline=true;
  await session.read();
  assert.equal(render().state,'ACCESS_FAILED');
  offline=false;
  for (const state of ['PREPARING','ACTIVE','REVOKED']) {
    response={...base,state,credentialAvailable:state==='ACTIVE'};
    await session.read();
    assert.equal(render().state,state);
    assert.equal(render().active,state==='ACTIVE');
    assert.equal(render().pass.passcode,undefined);
  }
  assert.ok(paths.every(path=>path==='/bookings/b/access/status'));
});

test('USB session rejection forwards the captured revision only for a matching request with HTTP 401', async () => {
  let request, rejected, revision=7;
  const seen=[];
  load('services/api/apiClient.js',{
    '../../config/api':{ACCESS_DEMO:true,LAN_DEVELOPMENT:true,API_BASE_URL:'https://127.0.0.1:5297/api'},
    '../authSessionService':{
      getAuthSessionRevision:()=>revision,
      getStoredAuthToken:async()=>({}),
      invalidateRejectedSession:async (_,value)=>seen.push(value),
    },
    axios:{create:()=>({interceptors:{
      request:{use:fn=>{request=fn;}},
      response:{use:(_,fn)=>{rejected=fn;}},
    }})},
  });
  const config=await request({url:'/bookings/my',baseURL:'https://127.0.0.1:5297/api',headers:{}});
  revision++;
  await assert.rejects(rejected({response:{status:403},config}));
  await assert.rejects(rejected({response:{status:401},config:{}}));
  assert.deepEqual(seen,[]);
  await assert.rejects(rejected({response:{status:401},config}));
  assert.deepEqual(seen,[7]);
});
for (const [platform, file, client] of [
  ['Mobile','features/booking/useDemoPass.js','../../services/api/apiClient'],
  ['Web','../../web-app/src/customer/features/bookings/viewmodels/useDemoPass.js','../../../../shared/services/api/apiClient'],
]) {
  test(platform+' status only, leading zeros, stale response, expiry and concealment', async t => {
    const values = [], cleanup = [], effects = [];
    let slot=0, calls=0, delay, state='ACTIVE', lifetime=60000;
    const hooks = {
      useState(initial) {
        const i=slot++;
        if (!(i in values)) values[i]=initial;
        return [values[i],v=>{values[i]=typeof v==='function'?v(values[i]):v;}];
      },
      useRef(initial) { return values[slot++] ??= {current:initial}; },
      useEffect(effect) { if(!cleanup.length) effects.push(effect); },
    };
    const digits='0'+String(require('node:crypto').randomInt(10000,100000));
    const api = { async get(url) {
      if(url.endsWith('/history')) return {data:{data:[]}};
      const now=Date.now();
      const data={demo:true,provider:'MOCK',bookingId:'b',now,start:now-1,end:now+lifetime,
        state,credentialAvailable:state==='ACTIVE',podId:'p'};
      if(!url.endsWith('/status')) {
        calls++;
        data.passcode=digits;
        if(delay) await delay;
      }
      return {data:{data}};
    }};
    const {useDemoPass} = load(file,{react:hooks,[client]:api});
    function render(){slot=0;return useDemoPass('b');}
    render();
    cleanup.push(...effects.map(effect=>effect()));
    t.after(()=>cleanup.forEach(fn=>fn()));
    await flush();
    assert.equal(calls,0);
    assert.equal(render().pass.passcode,undefined);
    render().toggle();
    await flush();
    assert.ok(render().pass.passcode===digits);
    render().toggle();
    assert.equal(render().pass,null);
    const session=values.find(v=>v?.current?.read).current;
    await session.read();
    let release;
    delay=new Promise(resolve=>{release=resolve;});
    render().toggle();
    state='REVOKED';
    await session.read();
    release();
    await flush();
    assert.equal(render().state,'REVOKED');
    assert.equal(render().pass.passcode,undefined);
    state='ACTIVE';
    lifetime=80;
    await session.read(true);
    await new Promise(resolve=>setTimeout(resolve,120));
    assert.equal(render().state,'EXPIRED');
    assert.equal(render().pass.passcode,undefined);
    lifetime=60000;
    delay=new Promise(resolve=>{release=resolve;});
    const pending=session.read(true);
    cleanup.forEach(fn=>fn());
    release();
    await pending;
    assert.equal(render().pass.passcode,undefined);
  });
}

test('Mobile screen unmounts the pass on blur, background and logout and rekeys on account switch',()=>{
  let focused=true, foreground='active', status='authenticated', id='first';
  const {default:Screen}=load('views/screens/AccessPassScreen.js',{
    react:{...React,useState:()=>[foreground,()=>{}],useEffect:()=>{}},
    'react-native':{AppState:{currentState:foreground},ScrollView:'Scroll',TouchableOpacity:'Button'},
    '@react-navigation/native':{useIsFocused:()=>focused},
    'react-native-safe-area-context':{SafeAreaView:'SafeArea'},
    'lucide-react-native':{ArrowLeft:'Back'},'../components/AppText':'Text',
    '../components/AccessPassCard':'Card','../../features/booking/useDemoPass':{},'../../config/api':{ACCESS_DEMO:true},
    '../../viewmodels/AuthSessionProvider':{useAuthSession:()=>({status,user:{id}})},
  });
  const session=()=>find(Screen({route:{params:{bookingId:'b'}}}),node=>node.type?.name==='Session');
  const first=session().key;
  focused=false; assert.ok(!session());
  focused=true; foreground='background'; assert.ok(!session());
  foreground='active'; assert.equal(session().key,first);
  id='second'; assert.notEqual(session().key,first);
  status='anonymous'; assert.ok(!session());
});
