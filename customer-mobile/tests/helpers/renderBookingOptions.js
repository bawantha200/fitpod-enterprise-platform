const assert = require('node:assert/strict');
const { load } = require('./groupBookingApiRender');
const React = require('react');

// Exercise the real provider with the existing Babel harness and a controlled
// effect scheduler. This does not measure native frame times.
module.exports = async function renderBookingOptions(origin, date, minutes) {
  let cursor, dirty = true;
  const state = [], effects = [], requests = [];
  const hooks = {
    ...React,
    useState(initial) {
      const key = cursor++;
      if (!(key in state)) state[key] = typeof initial === 'function' ? initial() : initial;
      return [state[key], value => {
        const next = typeof value === 'function' ? value(state[key]) : value;
        if (!Object.is(state[key],next)) dirty = true;
        state[key] = next;
      }];
    },
    useRef(initial) { return state[cursor++] ??= { current:initial }; },
    useCallback(fn) { return fn; },
    useMemo(fn) { return fn(); },
    useEffect(fn,deps) {
      const key = cursor++;
      const old = state[key];
      if (old && deps?.every((v,i)=>Object.is(v,old.deps[i]))) return;
      effects.push(()=>{ old?.cleanup?.(); state[key]={deps,cleanup:fn()}; });
    },
  };
  const api = {defaults:{}, get(path,{params={}}={}) {
    const url = new URL('/api'+path,origin);
    for(const [key,value] of Object.entries(params)) if(value!==undefined) url.searchParams.set(key,value);
    const request = fetch(url).then(async result=>({data:await result.json()}));
    requests.push(request);
    return request;
  }};
  const {BookingStateProvider} = load('viewmodels/useBookingViewModel.js',{
    react:hooks,'../services/api/apiClient':api,'../services/bookingHoldService':{resetBookingHolds(){}},
  });
  let vm;
  async function flush() {
    for(let i=0;dirty && i<16;i++) {
      dirty=false;
      cursor=0;
      vm=BookingStateProvider({}).props.value;
      effects.splice(0).forEach(run=>run());
      await Promise.all(requests.splice(0));
      await new Promise(setImmediate);
    }
    assert.equal(dirty,false);
  }
  try {
    const start=performance.now();
    await flush();
    if(minutes===null) {
      assert.ok(vm.durationsError);
      assert.equal(vm.startOptions.length,0);
      return;
    }
    vm.syncBookingParams({selectedDateKey:date});
    await flush();
    assert.equal(vm.selectedDateKey,date);
    if(minutes===0) {
      assert.ok(vm.durationsError);
      assert.equal(vm.startOptions.length,0);
      assert.equal(+vm.minDate,+vm.maxDate);
      return;
    }
    assert.deepEqual(vm.durations.map(item=>item.durationMinutes),[minutes]);
    assert.ok(vm.startOptions.length);
    vm.selectTime(vm.startOptions[0]);
    await flush();
    assert.equal(vm.getPaymentNavigationParams().durationMinutes,minutes);
    assert.ok(vm.getPaymentNavigationParams().selectionKey);
    console.log('Provider through slot selection (ms)',Math.round(performance.now()-start));
  } finally {
    for(const item of state) item?.cleanup?.();
  }
};
