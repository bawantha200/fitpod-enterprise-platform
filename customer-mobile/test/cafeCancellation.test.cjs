// Mocked React Native view and API. No emulator, gateway or database.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const babel = require('@babel/core');

function load(file, modules) {
  const {code} = babel.transformFileSync(path.join(__dirname,'../src',file), {
    babelrc:false, configFile:false,
    plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs'],
  });
  const exports = {};
  new Function('require','exports',code)(name => modules[name],exports);
  return exports;
}

test('mocked mobile cancellation modal requires a reason and prevents double tap', async () => {
  let index = 0, calls = 0, reloads = 0;
  const slots = [];
  const react = {
    createElement:(type,props,...children)=>({type,props,children:children.flat()}),
    useRef:value=>slots[index++] ??= {current:value},
    useState(value) {
      const i = index++;
      return [slots[i] ??= value, next => { slots[i] = next; }];
    },
  };
  const order = {id:'abc',source:'mobile',status:'pending',items:[],total:250,paymentStatus:'PAID',paymentMethod:'wallet'};
  const {default:Modal} = load('views/screens/CafeCancellation.js',{
    react, 'react-native':{TouchableOpacity:'button'},'react-native-safe-area-context':{},
    '../components/AppText':'text','../../models/cancellation':load('models/cancellation.js',{}),
    '../../services/cafeOrderApi':{async cancelCustomerOrder(snapshot,reason) {
      calls++;
      assert.equal(snapshot.id,'abc');
      assert.equal(reason,'Other');
      return {id:'abc',status:'cancelled'};
    }},
  });
  function button(label) {
    index=0;
    function find(node) {
      if (node?.type==='button' && node.children[0].children.includes(label)) return node.props;
      return node?.children?.map(find).find(Boolean);
    }
    return find(Modal({order,reload:()=>reloads++}));
  }
  button('Cancel Order').onPress();
  assert.equal(button('Confirm Cancellation').disabled,true);
  button('Keep Order').onPress();
  assert.equal(calls,0);
  button('Cancel Order').onPress();
  button('Other').onPress();
  const confirm = button('Confirm Cancellation');
  assert.equal(confirm.disabled,false);
  await Promise.all([confirm.onPress(),confirm.onPress()]);
  assert.equal(calls,1);
  assert.equal(reloads,1);
});
