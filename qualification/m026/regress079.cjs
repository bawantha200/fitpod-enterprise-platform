// Keep the original lifecycle and historical qualification fixtures intact.
const Module=require('node:module');
const path=require('node:path');
const fs=require('node:fs');
const assert=require('node:assert/strict');
assert.equal(process.env.DATABASE_URL,'postgres://127.0.0.1:1/test');
assert.equal(process.env.M02_LOCAL_PG,'1');
assert.equal(process.env.NODE_ENV,'test');
const mode=process.argv[2];
assert(['restart','history'].includes(mode));
const file=path.join(__dirname,mode==='restart'?'lifecycle.cjs':'history.cjs');
let source=fs.readFileSync(file,'utf8');
function edit(a,b){assert.equal(source.split(a).length,2);source=source.replace(a,()=>b);}
if(mode==='history'){
  edit("global.saveWeek07=week=>fs.writeFileSync(path.join(__dirname,'calendar.json'),JSON.stringify(week));",
    'global.saveWeek07=week=>assert.equal(week.days.length,7);');
  const marker='const copy=new Module(file,module);';
  edit(marker,`add("startTime:day+'T09:00:00+05:30',durationId:duration.id});",
    "const concurrent=await Promise.allSettled([soloAt('2090-01-19'),soloAt('2090-01-19')]);"+
    "assert.equal(concurrent.filter(r=>r.status==='fulfilled').length,1);"+
    "assert.equal(concurrent.find(r=>r.status==='rejected').reason.statusCode,409);"+
    "t.diagnostic('Concurrent solo one creation and one conflict');");
`+marker);
}else{
  const marker="assert.equal(await count('SELECT FROM booking_payment_refunds WHERE booking_id=$1',booking.id),1);";
  edit(marker,marker+`
    for (const id of [booking.id,shared.id,revised.id]) {
      const rows=(await a.query(\`SELECT p.amount::text FROM payments p
        JOIN wallet_transactions wt ON wt.payment_id=p.id AND wt.transaction_type='DEDUCTION'
        JOIN wallets w ON w.id=wt.wallet_id AND w.customer_id=p.customer_id
        WHERE p.booking_id=$1 AND p.status='SUCCESS' AND wt.amount=p.amount\`,[id])).rows;
      assert.deepEqual(rows.map(r=>r.amount),id===booking.id?['1500.00']:['750.00','750.00']);
    }
    assert.equal((await a.query(\`SELECT FROM booking_payment_refunds r
      JOIN payments p ON p.id=r.original_payment_id AND p.booking_id=r.booking_id AND p.customer_id=r.customer_id
      JOIN wallet_transactions wt ON wt.id=r.wallet_transaction_id
      JOIN wallets w ON w.id=wt.wallet_id AND w.customer_id=r.customer_id
      WHERE r.booking_id=$1 AND r.amount=1500 AND r.amount=p.amount AND wt.amount=r.amount\`,[booking.id])).rowCount,1);
    t.diagnostic('Verified solo and group wallet debits and original payment refund credit');
  `);
}
const copy=new Module(file,module);
copy.filename=file;
copy.paths=Module._nodeModulePaths(__dirname);
copy._compile(source,file);
