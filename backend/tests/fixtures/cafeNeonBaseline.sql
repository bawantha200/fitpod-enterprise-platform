CREATE TABLE users(id uuid PRIMARY KEY,name text,email text);
CREATE TABLE customer_profiles(id uuid PRIMARY KEY,user_id uuid REFERENCES users);
CREATE TABLE staff_profiles(id uuid PRIMARY KEY,user_id uuid);
ALTER TABLE customer_profiles ADD COLUMN phone text;
CREATE TABLE cafe_orders(id uuid PRIMARY KEY, order_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  customer_id uuid REFERENCES customer_profiles,staff_id uuid REFERENCES staff_profiles,guest_name text,guest_phone text,
  total_amount numeric(10,2) NOT NULL CHECK(total_amount>=0), order_type text CHECK(order_type IN ('WALK_IN','PRE_ORDER')),
  status text CHECK(status IN ('PENDING','ACCEPTED','PREPARING','READY','COMPLETED','REJECTED','CANCELLED')),
  payment_method text CHECK(payment_method IN ('wallet','online')),pickup_at timestamptz,notes text,
  created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
CREATE TABLE cafe_categories(id uuid PRIMARY KEY,is_active boolean,name text DEFAULT 'Drinks');
CREATE TABLE cafe_items(id uuid PRIMARY KEY,category_id uuid REFERENCES cafe_categories,name text,selling_price numeric(10,2),is_available boolean,deleted_at timestamptz);
CREATE TABLE order_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid REFERENCES cafe_orders,item_id uuid REFERENCES cafe_items,category_id uuid,item_name text,quantity integer CHECK(quantity>0),unit_price numeric(10,2));
CREATE TABLE cafe_order_status_history(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid REFERENCES cafe_orders,status text,changed_by uuid REFERENCES users,note text,created_at timestamptz default now());
CREATE TABLE wallets(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),customer_id uuid UNIQUE REFERENCES customer_profiles,balance numeric(12,2) CHECK(balance>=0),updated_at timestamptz);
CREATE TABLE bookings(id uuid PRIMARY KEY);
CREATE TABLE payments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),booking_id uuid REFERENCES bookings,
  cafe_order_id uuid REFERENCES cafe_orders,customer_id uuid NOT NULL REFERENCES customer_profiles,
  amount numeric(10,2) NOT NULL CHECK(amount>0),
  payment_type varchar(20) NOT NULL CHECK(payment_type IN ('TOPUP','BOOKING','CAFE_ORDER')),
  payment_gateway varchar(20) NOT NULL CHECK(payment_gateway IN ('WALLET','PAYHERE')),
  gateway_transaction_id varchar(255) UNIQUE,merchant_order_id varchar(255) UNIQUE,
  status varchar(20) NOT NULL CHECK(status IN ('PENDING','SUCCESS','FAILED')),paid_at timestamptz,created_at timestamptz DEFAULT now(),
  CHECK ((payment_type='BOOKING')=(booking_id IS NOT NULL) AND (payment_type='CAFE_ORDER')=(cafe_order_id IS NOT NULL)));
CREATE TABLE wallet_transactions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),wallet_id uuid REFERENCES wallets,
  amount numeric(12,2) CHECK(amount>0),transaction_type text CHECK(transaction_type IN ('CREDIT','DEDUCTION','TOPUP')),
  payment_id uuid REFERENCES payments,reference_id uuid,description text,created_at timestamptz DEFAULT now());
CREATE TABLE inventory_movements(legacy_id text UNIQUE,material_id uuid,kind text,reference text,occurred_at text,
  quantity numeric(12,3),detail text,source_occurred_at text,source_schema text,source_table text,source_timezone text,
  unique(kind,reference,material_id));
CREATE TABLE recipe_items(cafe_item_id uuid,raw_material_id uuid,quantity_required numeric(12,3));
CREATE TABLE raw_materials(id uuid PRIMARY KEY,current_quantity numeric(12,3),is_active boolean);
CREATE TABLE cafe_promotions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text,promo_code text,
  discount_type text,discount_value numeric(12,2),eligibility_scope text,audience_type text,
  starts_at timestamptz,ends_at timestamptz,max_redemptions int,per_customer_limit int,is_active boolean);
CREATE TABLE cafe_promotion_customers(promotion_id uuid,customer_id uuid);
CREATE TABLE cafe_promotion_categories(promotion_id uuid,category_id uuid);
CREATE TABLE cafe_promotion_products(promotion_id uuid,cafe_item_id uuid);
CREATE TABLE cafe_promotion_redemptions(promotion_id uuid REFERENCES cafe_promotions,order_id uuid UNIQUE REFERENCES cafe_orders,
  customer_id uuid REFERENCES customer_profiles,promotion_name_snapshot text,promo_code_snapshot text,discount_type_snapshot text,
  discount_value_snapshot numeric(12,2),order_subtotal_amount numeric(12,2),eligible_subtotal_amount numeric(12,2),
  discount_amount numeric(12,2),final_total numeric(12,2),redemption_state text CHECK(redemption_state IN ('reserved','redeemed','released')),
  updated_at timestamptz,redeemed_at timestamptz,released_at timestamptz,CHECK(final_total=order_subtotal_amount-discount_amount));
INSERT INTO users SELECT gen_random_uuid(),'Legacy',NULL;
INSERT INTO customer_profiles SELECT gen_random_uuid(),id,NULL FROM users;
INSERT INTO cafe_categories SELECT gen_random_uuid(),true;
INSERT INTO cafe_items SELECT gen_random_uuid(),id,'Legacy',100,true,NULL FROM cafe_categories;
INSERT INTO cafe_orders(id,customer_id,total_amount,order_type,status,payment_method)
 SELECT gen_random_uuid(),id,100,CASE WHEN n<=10 THEN 'PRE_ORDER' ELSE 'WALK_IN' END,
 CASE WHEN n<=7 THEN 'PENDING' WHEN n=8 THEN 'REJECTED' WHEN n=11 THEN 'ACCEPTED' ELSE 'COMPLETED' END,
 CASE WHEN n<=10 THEN 'online' END FROM customer_profiles CROSS JOIN generate_series(1,13) n;
INSERT INTO order_items(order_id,item_id,quantity,unit_price) SELECT o.id,i.id,1,100 FROM cafe_orders o CROSS JOIN cafe_items i;
