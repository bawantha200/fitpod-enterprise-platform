import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export function storageHarness(native,{noLocks=false} = {}) {
  const base = native ? '../../customer-mobile/src/' : '../src/customer/features/cafe-storefront/';
  const source = file => readFileSync(new URL(base + file,import.meta.url),'utf8');
  const data = new Map();
  const storage = {getItem:k=>data.get(k) ?? null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  let logout;
  const listeners = [];
  // Independent stores share one exclusive lock manager, with no storage events.
  const pending = new Map();
  const locks = { request(key,options,work) {
    if (options.ifAvailable && pending.has(key)) return Promise.resolve(work(null));
    const task = (pending.get(key) ?? Promise.resolve()).catch(()=>{}).then(()=>work({name:key}))
      .finally(()=>{if (pending.get(key) === task) pending.delete(key);});
    pending.set(key,task);
    return task;
  }};
  async function start(id) {
    storage.setItem('fitpod_user',JSON.stringify({id}));
    const context = {storage,localStorage:storage,navigator:{locks:noLocks ? undefined : locks},window:{addEventListener(name,fn){
      if (name === 'storage') listeners.push(fn);
      if (name === 'fitpod-cafe-logout') logout = fn;
    }}};
    const store = vm.runInNewContext(source('models/cafeCart.js').replace(/^import .*$/gm,'const MAX_QUANTITY_PER_ITEM = 20;').replace(/^export /gm,'') +
      '\n' + source('store/cafeCartStore.js').replace(/^import .*$/gm,'').replace(/^export /gm,'') +
      '\ncafeCartStore',context);
    if (native) await store.restore(id);
    return store;
  }
  return {start,data,storage,logout:()=>logout(),storageEvent:key=>listeners.forEach(fn=>fn({key}))};
}
