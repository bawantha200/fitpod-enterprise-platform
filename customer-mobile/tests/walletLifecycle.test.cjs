'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, find, words } = require('./helpers/groupBookingApiRender');

test('Mobile Wallet preserves history and balance while Cafe keeps direct card available',()=>{
  const hosts = new Proxy({}, {get:(_,key)=>key});
  const modules = {'react-native':hosts,'react-native-safe-area-context':hosts,'lucide-react-native':hosts,
    '../components/AppText':'Text','./AppText':'Text','../components/AddMoneyModal':'Modal',
    './AddMoneyModal':'Modal','../../services/api/apiClient':{}};
  const funds = {balance:98.25,details:{walletId:'demo'},transactions:[],addMoney:{visible:false},
    formatPrice:String,handleAddMoney:()=>{}};
  const Wallet=load('views/screens/WalletScreen.js',{...modules,
    '../../viewmodels/useWalletViewModel':()=>funds}).default;
  const Cards=load('views/components/CafePaymentCards.js',modules).default;
  for(const status of [undefined,'ACTIVE','INACTIVE']){
    funds.details.status=status;
    const tree=Wallet({navigation:{}});
    assert.match(words(tree),/98\.25/);
    assert.match(words(tree),/Recent transactions/);
    assert.equal(words(tree).includes('INACTIVE'),status==='INACTIVE');
    assert.equal(words(tree).includes('ACTIVE'),!!status);
    assert.equal(find(tree,n=>n.props?.onPress===funds.handleAddMoney).props.disabled,status==='INACTIVE');
    const cards=Cards({funds,total:500,selected:'wallet',locked:false});
    assert.equal(find(cards,n=>n.key==='wallet').props.disabled,status==='INACTIVE');
    assert.equal(find(cards,n=>n.key==='online').props.disabled,false);
    assert.equal(words(cards).includes('Top Up Wallet'),status!=='INACTIVE');
  }
});

test('Booking balance remains readable across a change to inactive',async()=>{
  let status;
  const {getWalletBalance}=load('services/walletService.js',{
    '../features/payments/paymentRequest':{paymentRequest:async()=>({balance:'98.25',status})},
  });
  const flags=[];
  for (status of [undefined,'ACTIVE','INACTIVE']) {
    assert.equal(await getWalletBalance(value=>flags.push(value)),98.25);
  }
  assert.deepEqual(flags,[false,false,true]);
});

for (const stale of [false,true]) test('inactive Wallet blocks SDK even when stale='+stale, async()=>{
  const local=new Map();
  let posts=0, opens=0;
  const {walletAttempt}=load('features/payments/walletAttempt.js',{
    '../../config/api':{USER_KEY:'user'},
    'react-native':{NativeModules:{PayhereOfficial:{}}},
    '@react-native-async-storage/async-storage':{
      getItem:k=>k==='user'?JSON.stringify({id:'demo'}):local.get(k)||null,
      setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k),
    },
    './payHereSdk':{requirePayHere:()=>{},openPayHere:()=>{opens++;}},
    './paymentRequest':{paymentRequest:async path=>{
      if(path==='/wallet/topups/pending')return null;
      if(path==='/wallet')return {status:stale?'ACTIVE':'INACTIVE',requestKey:require('crypto').randomUUID()};
      assert.equal(path,'/wallet/topups');
      posts++;
      throw Object.assign(new Error(),{code:'WALLET_INACTIVE',status:409});
    }},
  });
  await assert.rejects(walletAttempt(500),{code:'WALLET_INACTIVE'});
  assert.equal(posts,Number(stale));
  assert.equal(opens,0);
  assert.equal(local.size,0);
});
