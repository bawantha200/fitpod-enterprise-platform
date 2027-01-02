'use strict';
// Restricted synthetic fixture for direct pass demonstrations outside public opening hours.
// Real configured customer slot selection is exercised separately by Verify.
module.exports=async function group(pool,acceptance){
  const fs=require('node:fs');
  const marker='acceptance-0972';
  const {commitGroupPayments}=require('../../src/modules/booking/repositories/groupWalletWorkflowRepository');
  const tx=await pool.connect();
  try{
    await tx.query('BEGIN');
    if(acceptance==='Revoke'){
      const id=fs.readFileSync(marker,'utf8');
      if(id!==fs.readFileSync('group-id','utf8'))throw Error();
      const result=await tx.query(`SELECT id FROM bookings WHERE id=$1 AND status='CONFIRMED'
        AND payment_status='COMPLETED' AND booking_type='SHARED' AND start_time<=now() AND now()<end_time
        AND fitpod_access.presentation(id)='ACTIVE' FOR UPDATE`,[id]);
      if(result.rowCount!==1)throw Error();
      await require('../../src/modules/booking/access/accessRepository').cancel(tx,id);
      await tx.query('COMMIT');
      console.log('Fixture revocation requested. Booking and payment remain confirmed.');
      return;
    }
    const {rows:people}=await tx.query(`SELECT cp.id,u.name FROM customer_profiles cp JOIN users u ON u.id=cp.user_id
      WHERE u.name IN ('Demo owner','Demo paid','Demo unpaid') ORDER BY u.name`);
    if(people.length!==3)throw Error();
    const {rows:[pod]}=await tx.query(`SELECT id FROM pods p WHERE p.tuya_device_id LIKE 'mock:%'
      AND NOT EXISTS(SELECT FROM bookings b WHERE b.pod_id=p.id AND b.status IN ('PENDING','CONFIRMED')
        AND b.occupied_until>now()) ORDER BY name DESC LIMIT 1 FOR UPDATE`);
    const {rows:[booking]}=await tx.query(`SELECT * FROM issue_booking($1,$2,'SHARED',now()+interval '10 seconds',
      now()+interval '60 minutes 10 seconds',1500,1,15,60,5)`,[people[0].id,pod.id]);
    const byCustomer=new Map();
    for(const person of people){
      const paid=person!==people[2];
      const {rows:[participant]}=await tx.query(`INSERT INTO booking_participants(booking_id,customer_id,split_amount,status,accepted_at)
        VALUES($1,$2,$3,$4,now()) RETURNING id`,[booking.id,person.id,paid?750:0,paid?'ACCEPTED':'DECLINED']);
      byCustomer.set(person.id,participant);
    }
    await tx.query(`INSERT INTO group_booking_workflows(booking_id,original_total,invitation_expires_at,confirmation_expires_at,
      protocol_version,request_key,request_fingerprint,single_deadline)
      SELECT id,total_amount,hold_expires_at,hold_expires_at,2,gen_random_uuid(),'synthetic',true
      FROM bookings WHERE id=$1`,[booking.id]);
    await tx.query(`INSERT INTO group_booking_participant_terms(participant_id,original_share)
      SELECT id,750 FROM booking_participants WHERE booking_id=$1`,[booking.id]);
    const charges=people.slice(0,2).map(p=>({customerId:p.id,amountCents:75000,authorizedCents:75000}));
    const settle=()=>commitGroupPayments(tx,{booking,charges,shares:charges,byCustomer,deadline:booking.hold_expires_at});
    if(acceptance==='LeadingZero'){
      await require('../../src/modules/booking/access/isolatedIntegration').leadingZeroFixture(tx,settle);
    }else await settle();
    await tx.query('COMMIT');
    if(acceptance==='LeadingZero')fs.writeFileSync(marker,booking.id);
    fs.writeFileSync('group-id',booking.id);
    console.log('Synthetic shared booking',booking.id);
  }catch(err){await tx.query('ROLLBACK');throw err;}
  finally{tx.release();}
};
