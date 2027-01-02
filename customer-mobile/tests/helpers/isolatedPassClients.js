// Test-only hook host. No login, network, storage, or native bridge.
const assert = require('node:assert/strict');
const { load } = require('./groupBookingApiRender');

module.exports = async function verifyClients(id, request, matches) {
  for (const [file, client] of [
    ['features/booking/useDemoPass.js','../../services/api/apiClient'],
    ['../../web-app/src/customer/features/bookings/viewmodels/useDemoPass.js','../../../../shared/services/api/apiClient'],
  ]) {
    let slot=0, mounted=false, pending;
    const values=[], effects=[];
    const hooks={
      useState(initial) {
        const i=slot++;
        if (!(i in values)) values[i]=initial;
        return [values[i],v=>{ values[i]=typeof v==='function'?v(values[i]):v; }];
      },
      useRef(initial) { return values[slot++] ??= {current:initial}; },
      useEffect(fn) { if (!mounted) effects.push(fn); },
    };
    const api={get(path) {
      if (path.endsWith('/history')) return Promise.resolve({data:{data:[]}});
      pending=request(path.endsWith('/status')?'status':'read').then(data=>({data:{data}}));
      return pending;
    }};
    const {useDemoPass}=load(file,{react:hooks,[client]:api});
    function render(){slot=0;return useDemoPass(id);}
    render();
    mounted=true;
    const cleanup=effects.map(fn=>fn());
    try {
      await pending;
      assert.equal(render().active,true);
      assert.equal(render().pass.passcode,undefined);
      render().toggle();
      await pending;
      assert.ok(matches(render().pass.passcode));
    } finally { cleanup.forEach(fn=>fn()); }
  }
};
