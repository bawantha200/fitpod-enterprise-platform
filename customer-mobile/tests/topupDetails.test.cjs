const test=require('node:test');
const assert=require('node:assert/strict');
const {load,words}=require('./helpers/groupBookingApiRender');
const orderId='WT-261229-ABCDEF';
const receipt={orderId,amount:100,method:'PAYHERE',currency:'LKR',transactionId:'ledger',
  status:'paid',verification:'credited',creditConfirmed:true,newBalance:500,raw:'excluded'};
function setup(){
  const state={owner:'first',fetch:async()=>receipt};
  const details=load('features/payments/topupDetails.js',{
    '@react-native-async-storage/async-storage':{getItem:async()=>JSON.stringify({id:state.owner})},
    '../../config/api':{USER_KEY:'user'},'./paymentRequest':{paymentRequest:()=>state.fetch()},
  });
  state.reader=details.detailReader(value=>{state.result=value;});
  const {PaymentFields}=load('views/components/TopupDetails.js',{
    'react-native':{View:'View',TouchableOpacity:'Button'},'@react-navigation/native':{},
    '../../features/payments/topupDetails':details,'./AppText':'Text',
  });
  state.text=()=>words(PaymentFields({result:state.result}));
  return state;
}
test('Mobile confirmation requires a linked ledger and shows projected receipt fields only',async()=>{
  const s=setup();
  await s.reader.refresh(orderId);
  assert.match(s.text(),/Wallet credit confirmed/);
  assert.match(s.text(),/ledger/);
  assert.equal(s.result.receipt.newBalance,500);
  assert.doesNotMatch(JSON.stringify(s.result),/excluded/);
  for(const verification of ['pending','failed','cancelled','review','awaiting_credit','reversed','refunded']){
    s.fetch=async()=>({...receipt,verification});
    await s.reader.refresh(orderId);
    assert.equal(s.result.receipt,null);
    assert.doesNotMatch(s.text(),/Wallet credit confirmed/);
  }
});
test('Mobile blur, account changes, expiry, re-entry and retries reject stale evidence',async()=>{
  const s=setup();
  for(const action of [()=>s.reader.clear(),()=>{s.owner='second';}]){
    s.fetch=async()=>{action();return receipt;};
    await s.reader.refresh(orderId);
    assert.equal(s.result,null);
  }
  for(const status of [401,404,503,undefined]){
    s.fetch=async()=>{throw Object.assign(Error(),{status});};
    await s.reader.refresh(orderId);
    assert.match(s.text(),/Retry/);
  }
  s.fetch=async()=>receipt;
  await s.reader.refresh(orderId);
  assert.equal(s.result.receipt.orderId,orderId);
});

test('focus, foreground, blur and unmount refresh or clear Mobile evidence',()=>{
  let focus, change, removed=false;
  const calls=[];
  const {useTopupDetails}=load('views/components/TopupDetails.js',{
    react:{useMemo:fn=>fn(),useCallback:fn=>fn,useState:()=>[null,()=>{}]},
    'react-native':{AppState:{addEventListener:(name,fn)=>{
      assert.equal(name,'change');change=fn;return {remove(){removed=true;}};
    }}},
    '@react-navigation/native':{useFocusEffect:fn=>{focus=fn;}},
    '../../features/payments/topupDetails':{detailReader:()=>({
      refresh:id=>calls.push(id),clear:()=>calls.push(null),
    })},'./AppText':'Text',
  });
  useTopupDetails(orderId);
  const blur=focus();
  change('background');change('active');blur();
  assert.equal(removed,true);
  assert.deepEqual(calls,[orderId,null,orderId,null]);
});

test('account switching cannot inherit an in-flight Wallet attempt',async()=>{
  let user='first', release;
  const details=load('features/payments/walletAttempt.js',{
    '@react-native-async-storage/async-storage':{getItem:async key=>{
      if(key==='user')return JSON.stringify({id:user});
      if(key.endsWith('.first'))return JSON.stringify({orderId,amount:100});
      return null;
    }},
    'react-native':{NativeModules:{}},'../../config/api':{USER_KEY:'user'},
    './paymentRequest':{paymentRequest:()=>new Promise(resolve=>{release=resolve;})},
    './payHereSdk':{},
  });
  const first=details.walletAttempt();
  await new Promise(resolve=>setImmediate(resolve));
  user='second';
  assert.equal(await details.walletAttempt(),null);
  release(receipt);
  assert.deepEqual(await first,{status:'pending'});
});
