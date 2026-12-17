CREATE TABLE public.bookings(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),customer_id uuid NOT NULL REFERENCES public.customer_profiles(id),
  staff_id uuid REFERENCES public.staff_profiles(id),status text NOT NULL, starts_at timestamptz NOT NULL);
CREATE TABLE public.payments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),booking_id uuid NOT NULL REFERENCES public.bookings(id),amount numeric NOT NULL CHECK(amount>=0));
CREATE TABLE public.wallets(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),customer_id uuid NOT NULL REFERENCES public.customer_profiles(id),balance numeric NOT NULL CHECK(balance>=0));
CREATE TABLE public.wallet_transactions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),wallet_id uuid NOT NULL REFERENCES public.wallets(id),amount numeric NOT NULL);
CREATE TABLE public.booking_passcodes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),booking_id uuid NOT NULL REFERENCES public.bookings(id),passcode_hash text NOT NULL);
CREATE TABLE public.cafe_categories(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name varchar(100) NOT NULL,description text,
  is_active boolean NOT NULL DEFAULT true,sort_order int NOT NULL DEFAULT 0,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.cafe_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),category_id uuid REFERENCES public.cafe_categories(id) ON DELETE RESTRICT,
  category varchar(100),name varchar(150) NOT NULL,description text,selling_price numeric NOT NULL CHECK(selling_price>=0),image_url text,
  is_available boolean NOT NULL DEFAULT true,deleted_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.bookings(customer_id,staff_id,status,starts_at) SELECT c.id,s.id,'CONFIRMED',now() FROM public.customer_profiles c CROSS JOIN public.staff_profiles s;
INSERT INTO public.payments(booking_id,amount) SELECT id,500 FROM public.bookings;
INSERT INTO public.wallets(customer_id,balance) SELECT id,1200 FROM public.customer_profiles;
INSERT INTO public.wallet_transactions(wallet_id,amount) SELECT id,1200 FROM public.wallets;
INSERT INTO public.booking_passcodes(booking_id,passcode_hash) SELECT id,'synthetic-passcode-hash' FROM public.bookings;
WITH category AS (INSERT INTO public.cafe_categories(name) VALUES ('Fixture Drinks') RETURNING id)
INSERT INTO public.cafe_items(category_id,name,selling_price) SELECT id,'Fixture Iced Tea',500 FROM category;
