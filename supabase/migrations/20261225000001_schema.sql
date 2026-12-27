-- MedPath schema: tables, row-level security, audit trail.
-- Quantities are whole base units (tablet, bottle...). MRP and rates are per pack.
create schema if not exists app;

create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name <> ''),
  created_at timestamptz not null default now()
);

create table units (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations,
  kind text not null check (kind in ('store','lab')),
  name text not null check (name <> ''),
  address text not null default '',
  phone text not null default '',
  email text not null default '',
  gstin text not null default '',
  gst_mode text not null default 'unregistered' check (gst_mode in ('regular','composition','unregistered')),
  licence_no text not null default '',
  invoice_prefix text not null check (invoice_prefix ~ '^[A-Z0-9]{1,4}$'),
  footer text not null default '',
  wa_phone_id text not null default '',
  unique (org_id, invoice_prefix)
);

create table members (
  user_id uuid primary key references auth.users on delete restrict,
  org_id uuid not null references organizations,
  unit_id uuid references units,
  role text not null check (role in ('owner','store','lab','pathologist')),
  name text not null,
  email text not null default '',
  qualification text not null default '',
  reg_no text not null default '',
  can_verify boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (role = 'owner' or unit_id is not null),
  -- a report signatory must have a registration number on file
  check (not can_verify or (role in ('owner','pathologist') and reg_no <> '' and qualification <> ''))
);

create table counters (
  scope uuid not null, series text not null, fy text not null, last int not null,
  primary key (scope, series, fy)
);

create table customers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations,
  code text not null,
  name text not null check (btrim(name) <> ''),
  phone text check (phone ~ '^[6-9][0-9]{9}$'),
  age smallint check (age between 0 and 130),
  age_on date not null default current_date,
  gender text check (gender in ('M','F','O')),
  address text not null default '',
  notes text not null default '',
  wa_consent boolean not null default false,
  created_at timestamptz not null default now(),
  unique (org_id, code)
);
create index on customers (org_id, phone);
create index on customers (org_id, lower(name));

create table doctors (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations,
  name text not null check (btrim(name) <> ''),
  phone text not null default '', reg_no text not null default '', address text not null default '',
  unique (org_id, name)
);

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations,
  unit_id uuid not null references units,
  name text not null check (btrim(name) <> ''),
  phone text not null default '', gstin text not null default '',
  licence_no text not null default '', address text not null default '',
  unique (unit_id, name)
);

create table medicines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations,
  unit_id uuid not null references units,
  name text not null check (btrim(name) <> ''),
  generic text not null default '',
  manufacturer text not null default '',
  pack_label text not null default 'strip',
  pack_size int not null default 10 check (pack_size > 0),
  hsn text not null default '3004',
  gst_rate numeric(5,2) not null default 5 check (gst_rate between 0 and 40),
  schedule text not null default 'OTC' check (schedule in ('OTC','H','H1','X')),
  reorder_level int not null default 0 check (reorder_level >= 0),
  rack text not null default '', barcode text not null default '',
  active boolean not null default true,
  unique (unit_id, name)
);
create index on medicines (unit_id, lower(generic));

create table batches (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations,
  unit_id uuid not null references units,
  medicine_id uuid not null references medicines,
  batch_no text not null check (btrim(batch_no) <> ''),
  expiry date not null,
  mrp numeric(12,2) not null check (mrp > 0),
  unit_cost numeric(14,4) not null default 0 check (unit_cost >= 0),
  qty int not null default 0 check (qty >= 0),
  unique (medicine_id, batch_no, expiry, mrp)
);
create index on batches (unit_id, expiry) where qty > 0;

create table stock_moves (
  id bigint generated always as identity primary key,
  org_id uuid not null references organizations,
  unit_id uuid not null references units,
  medicine_id uuid not null references medicines,
  batch_id uuid not null references batches,
  delta int not null check (delta <> 0),
  reason text not null check (reason in ('purchase','sale','sale_return','cancel','damage','expired','count','supplier_return')),
  value numeric(14,2) not null default 0,
  ref_id uuid, note text not null default '',
  created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create index on stock_moves (batch_id);
create index on stock_moves (unit_id, created_at);

create table purchases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations,
  unit_id uuid not null references units,
  supplier_id uuid not null references suppliers,
  bill_no text not null check (btrim(bill_no) <> ''),
  bill_date date not null,
  taxable numeric(14,2) not null, gst numeric(14,2) not null, total numeric(14,2) not null,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  unique (supplier_id, bill_no, bill_date)
);
create index on purchases (unit_id, bill_date);
create table purchase_items (
  id bigint generated always as identity primary key,
  unit_id uuid not null references units,
  purchase_id uuid not null references purchases,
  medicine_id uuid not null references medicines,
  batch_id uuid not null references batches,
  packs int not null check (packs > 0), free_packs int not null default 0 check (free_packs >= 0),
  rate numeric(12,2) not null check (rate >= 0), mrp numeric(12,2) not null,
  gst_rate numeric(5,2) not null, amount numeric(14,2) not null
);
create index on purchase_items (purchase_id);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations,
  unit_id uuid not null references units,
  kind text not null check (kind in ('sale','lab')),
  number text not null,
  client_ref uuid not null,
  customer_id uuid references customers,
  customer_name text not null default 'Walk-in', customer_phone text, customer_address text not null default '',
  doctor_name text not null default '', doctor_address text not null default '',
  gst_mode text not null,
  gross numeric(14,2) not null, discount numeric(14,2) not null,
  taxable numeric(14,2) not null, cgst numeric(14,2) not null, sgst numeric(14,2) not null,
  round_off numeric(6,2) not null, total numeric(14,2) not null check (total >= 0),
  paid numeric(14,2) not null default 0, returned numeric(14,2) not null default 0,
  due numeric(14,2) generated always as (case when status = 'cancelled' then 0 else total - returned - paid end) stored,
  status text not null default 'final' check (status in ('final','cancelled')),
  cancel_reason text not null default '',
  created_by uuid default auth.uid(), created_by_name text not null default '',
  created_at timestamptz not null default now(),
  unique (unit_id, number), unique (unit_id, client_ref),
  check (status = 'cancelled' or total - returned - paid >= 0)
);
create index on invoices (unit_id, created_at);
create index on invoices (customer_id);
create index on invoices (unit_id) where status = 'final' and total - returned - paid > 0;

create table invoice_items (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references units,
  invoice_id uuid not null references invoices,
  seq int not null,
  medicine_id uuid references medicines, batch_id uuid references batches, test_id uuid,
  description text not null, hsn text not null default '', manufacturer text not null default '',
  schedule text not null default 'OTC', batch_no text not null default '', expiry date,
  mrp numeric(12,2) not null, pack_size int not null default 1, qty int not null check (qty > 0),
  discount_pct numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  gross numeric(14,2) not null, amount numeric(14,2) not null,
  gst_rate numeric(5,2) not null default 0, taxable numeric(14,2) not null, gst numeric(14,2) not null,
  cost numeric(14,2) not null default 0,
  returned_qty int not null default 0, check (returned_qty between 0 and qty)
);
create index on invoice_items (invoice_id);

create table payments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations,
  unit_id uuid not null references units,
  invoice_id uuid not null references invoices,
  amount numeric(14,2) not null check (amount <> 0),
  mode text not null check (mode in ('cash','upi','card')),
  reference text not null default '',
  created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create index on payments (invoice_id);
create index on payments (unit_id, created_at);

create table returns (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations,
  unit_id uuid not null references units,
  invoice_id uuid not null references invoices,
  number text not null, amount numeric(14,2) not null, gst numeric(14,2) not null,
  cost numeric(14,2) not null, refunded numeric(14,2) not null, reason text not null,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  unique (unit_id, number)
);
create index on returns (unit_id, created_at);
create table return_items (
  id bigint generated always as identity primary key,
  unit_id uuid not null references units,
  return_id uuid not null references returns, item_id uuid not null references invoice_items,
  qty int not null, amount numeric(14,2) not null, restocked boolean not null
);

create table expenses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations,
  unit_id uuid not null references units,
  category text not null check (btrim(category) <> ''), amount numeric(14,2) not null check (amount > 0),
  spent_on date not null, note text not null default '',
  created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create index on expenses (unit_id, spent_on);

create table tests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations,
  unit_id uuid not null references units,
  code text not null, name text not null check (btrim(name) <> ''),
  category text not null default 'General', sample_type text not null default 'Blood',
  method text not null default '', price numeric(12,2) not null check (price >= 0),
  active boolean not null default true,
  unique (unit_id, code)
);
create table test_params (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references units,
  test_id uuid not null references tests on delete cascade,
  seq int not null, name text not null, uom text not null default '',
  -- [{"g":"M|F|A","amin":0,"amax":130,"lo":13,"hi":17,"text":""}] first match wins
  ranges jsonb not null default '[]' check (jsonb_typeof(ranges) = 'array')
);
create index on test_params (test_id);

create table bookings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations,
  unit_id uuid not null references units,
  number text not null, invoice_id uuid not null unique references invoices,
  customer_id uuid not null references customers,
  patient_age int, patient_gender text, referred_by text not null default '',
  status text not null default 'booked'
    check (status in ('booked','collected','processing','entered','verified','delivered','cancelled')),
  sample_no text, collected_at timestamptz, remarks text not null default '',
  created_at timestamptz not null default now(),
  unique (unit_id, number), unique (unit_id, sample_no)
);
create index on bookings (unit_id, created_at);
create index on bookings (customer_id);
create table results (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references units,
  booking_id uuid not null references bookings,
  test_id uuid not null references tests, test_name text not null, category text not null, method text not null,
  tseq int not null, seq int not null, name text not null, uom text not null,
  lo numeric, hi numeric, ref_text text not null default '',
  value text not null default '', flag text not null default '' check (flag in ('','L','H')),
  entered_by uuid, entered_at timestamptz
);
create index on results (booking_id);
create table lab_reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations,
  unit_id uuid not null references units,
  booking_id uuid not null references bookings, version int not null,
  snapshot jsonb not null, withdrawn_reason text,
  verified_by uuid not null, verified_at timestamptz not null default now(),
  unique (booking_id, version)
);

create table messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations,
  unit_id uuid not null references units,
  customer_id uuid references customers, phone text not null,
  kind text not null check (kind in ('invoice','payment','report')), ref_id uuid not null,
  channel text not null check (channel in ('manual','api')),
  status text not null check (status in ('opened','queued','sent','delivered','read','failed')),
  wa_id text unique, error text not null default '',
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on messages (unit_id, created_at);
create index on messages (ref_id);

-- Only a hash of each share token is stored; readable by the server alone.
create table share_links (
  token_hash text primary key, org_id uuid not null references organizations, unit_id uuid not null references units,
  kind text not null check (kind in ('invoice','report')), ref_id uuid not null,
  expires_at timestamptz not null, created_by uuid, created_at timestamptz not null default now()
);

create table closings (
  org_id uuid not null references organizations, unit_id uuid not null references units,
  month date not null check (extract(day from month) = 1),
  totals jsonb not null, closed_by uuid default auth.uid(), closed_at timestamptz not null default now(),
  primary key (unit_id, month)
);

create table audit_logs (
  id bigint generated always as identity primary key,
  org_id uuid not null, unit_id uuid, table_name text not null, row_id text not null, action text not null,
  old_data jsonb, new_data jsonb, user_id uuid, at timestamptz not null default now()
);
create index on audit_logs (org_id, at desc);

-- ---------- identity helpers ----------
create function app.org() returns uuid language sql stable security definer set search_path = '' as
$$ select org_id from public.members where user_id = auth.uid() and active $$;
create function app.role() returns text language sql stable security definer set search_path = '' as
$$ select role from public.members where user_id = auth.uid() and active $$;
create function app.my_units() returns setof uuid language sql stable security definer set search_path = '' as
$$ select u.id from public.units u join public.members m on m.org_id = u.org_id
   where m.user_id = auth.uid() and m.active and (m.unit_id is null or m.unit_id = u.id) $$;
create function app.today() returns date language sql stable set search_path = '' as
$$ select (now() at time zone 'Asia/Kolkata')::date $$;
create function app.day(t timestamptz) returns date language sql stable set search_path = '' as
$$ select (t at time zone 'Asia/Kolkata')::date $$;
create function app.next_no(p_scope uuid, p_series text, p_fy text) returns int language sql set search_path = '' as
$$ insert into public.counters as c values (p_scope, p_series, p_fy, 1)
   on conflict (scope, series, fy) do update set last = c.last + 1 returning last $$;
create function app.fy() returns text language sql stable set search_path = '' as
$$ select to_char(d - interval '3 months', 'YY') || to_char(d + interval '9 months', 'YY') from (select app.today() d) x $$;
create function app.assert_open(p_unit uuid, p_day date) returns void language plpgsql stable set search_path = '' as $$
begin
  if exists (select 1 from public.closings where unit_id = p_unit and month = date_trunc('month', p_day)::date) then
    raise exception 'The month % is closed for this unit', to_char(p_day, 'Mon YYYY');
  end if;
end $$;

-- ---------- triggers ----------
create function app.audit() returns trigger language plpgsql security definer set search_path = '' as $$
declare o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
        n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
        r jsonb := coalesce(n, o); u uuid; org uuid;
begin
  if o is not distinct from n then return null; end if;
  u := case when tg_table_name = 'units' then (r->>'id')::uuid else (r->>'unit_id')::uuid end;
  org := coalesce((r->>'org_id')::uuid, (select org_id from public.units where id = u));
  insert into public.audit_logs (org_id, unit_id, table_name, row_id, action, old_data, new_data, user_id)
  values (org, u, tg_table_name, coalesce(r->>'id', r->>'user_id', r->>'month'), lower(tg_op), o, n, auth.uid());
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['units','members','customers','suppliers','medicines','batches','purchases','invoices',
    'payments','returns','expenses','tests','test_params','bookings','results','lab_reports','closings'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit()', t);
  end loop;
end $$;

create function app.customer_defaults() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.code := 'P' || lpad(app.next_no(new.org_id, 'customer', '')::text, 6, '0');
    new.age_on := app.today();
  else
    new.code := old.code; new.org_id := old.org_id;
    new.age_on := case when new.age is distinct from old.age then app.today() else old.age_on end;
  end if;
  return new;
end $$;
create trigger defaults before insert or update on customers for each row execute function app.customer_defaults();

create function app.expense_open() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then perform app.assert_open(old.unit_id, old.spent_on); end if;
  if tg_op <> 'DELETE' then perform app.assert_open(new.unit_id, new.spent_on); return new; end if;
  return old;
end $$;
create trigger month_open before insert or update or delete on expenses for each row execute function app.expense_open();

-- pack_size defines what one unit of stock means, so it is frozen once stock exists
create function app.medicine_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.unit_id <> old.unit_id then raise exception 'A medicine cannot be moved to another unit'; end if;
  if new.pack_size <> old.pack_size and exists (select 1 from public.batches where medicine_id = old.id) then
    raise exception 'Pack size cannot change after stock has been entered. Add a new medicine instead.';
  end if;
  return new;
end $$;
create trigger guard before update on medicines for each row execute function app.medicine_guard();

-- ---------- privileges and row-level security ----------
revoke all on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
grant usage on schema app to authenticated, service_role;
revoke execute on all functions in schema app from public;
grant execute on function app.org(), app.role(), app.my_units(), app.today(), app.day(timestamptz) to authenticated, service_role;
grant all on all tables in schema public to service_role;
grant select on all tables in schema public to authenticated;
revoke all on share_links, counters from authenticated;

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  foreach t in array array['suppliers','medicines','batches','stock_moves','purchases','purchase_items','invoices','invoice_items',
    'payments','returns','return_items','expenses','tests','test_params','bookings','results','lab_reports','messages','closings'] loop
    execute format('create policy read on public.%I for select to authenticated using (unit_id = any (array(select app.my_units())))', t);
  end loop;
end $$;
create policy read on organizations for select to authenticated using (id = (select app.org()));
create policy read on units for select to authenticated using (org_id = (select app.org()));
create policy read on members for select to authenticated using (org_id = (select app.org()));
create policy read on audit_logs for select to authenticated using (org_id = (select app.org()) and (select app.role()) = 'owner');

-- plain records staff may edit directly; everything involving money, stock or results goes through functions
grant insert, update on customers, doctors, suppliers, medicines, tests to authenticated;
grant insert, delete on expenses to authenticated;
grant update (name, address, phone, email, gstin, gst_mode, licence_no, footer, wa_phone_id) on units to authenticated;
create policy edit on units for update to authenticated
  using (org_id = (select app.org()) and (select app.role()) = 'owner') with check (org_id = (select app.org()));
do $$ declare t text; begin
  foreach t in array array['customers','doctors'] loop
    execute format('create policy read on public.%I for select to authenticated using (org_id = (select app.org()))', t);
    execute format('create policy ins on public.%I for insert to authenticated with check (org_id = (select app.org()))', t);
    execute format('create policy upd on public.%I for update to authenticated using (org_id = (select app.org())) with check (org_id = (select app.org()))', t);
  end loop;
  foreach t in array array['suppliers','medicines','tests','expenses'] loop
    execute format('create policy ins on public.%I for insert to authenticated with check (org_id = (select app.org()) and unit_id = any (array(select app.my_units())))', t);
  end loop;
  foreach t in array array['suppliers','medicines','tests'] loop
    execute format('create policy upd on public.%I for update to authenticated using (unit_id = any (array(select app.my_units()))) with check (org_id = (select app.org()) and unit_id = any (array(select app.my_units())))', t);
  end loop;
end $$;
create policy del on expenses for delete to authenticated using (unit_id = any (array(select app.my_units())) and (select app.role()) = 'owner');
