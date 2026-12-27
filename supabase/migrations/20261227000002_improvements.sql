-- Purchase correction, lab calculations, test packages, previous results, UPI and reminders.
alter table units add column upi_id text not null default '' check (upi_id = '' or upi_id ~ '^[A-Za-z0-9._-]{2,}@[A-Za-z0-9.]{2,}$');
grant update (upi_id) on units to authenticated;
alter table customers add column wa_reminders boolean not null default false;
alter table invoices add column refill_on date;
alter table messages drop constraint messages_kind_check, add constraint messages_kind_check check (kind in ('invoice','payment','report','due','refill'));

-- ---------- purchase correction ----------
alter table purchases add column status text not null default 'final' check (status in ('final','cancelled')),
  add column change_reason text not null default '';
alter table purchases drop constraint purchases_supplier_id_bill_no_bill_date_key;
create unique index purchases_bill_once on purchases (supplier_id, bill_no, bill_date) where status = 'final';
alter table stock_moves drop constraint stock_moves_reason_check, add constraint stock_moves_reason_check
  check (reason in ('purchase','sale','sale_return','cancel','damage','expired','count','supplier_return','purchase_fix'));
create trigger audit after insert or update or delete on purchase_items for each row execute function app.audit();

-- Adds the lines of a supplier bill to stock and sets its totals.
create function app.receive_items(p_purchase uuid, p_items jsonb, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.purchases; u public.units; m public.medicines; b public.batches; x jsonb;
  n_packs int; n_free int; v_rate numeric; v_mrp numeric; gr numeric; amt numeric; g numeric; n int; c numeric; s_t numeric := 0; s_g numeric := 0;
begin
  select * into p from public.purchases where id = p_purchase;
  select * into u from public.units where id = p.unit_id;
  if coalesce(jsonb_array_length(p_items), 0) = 0 then raise exception 'Add at least one medicine'; end if;
  for x in select * from jsonb_array_elements(p_items) loop
    select * into m from public.medicines where id = (x->>'medicine_id')::uuid and unit_id = u.id;
    if m.id is null then raise exception 'Medicine not found'; end if;
    n_packs := (x->>'packs')::int; n_free := coalesce((x->>'free_packs')::int, 0); v_rate := round((x->>'rate')::numeric, 2);
    v_mrp := round((x->>'mrp')::numeric, 2); gr := coalesce((x->>'gst_rate')::numeric, m.gst_rate);
    if coalesce(n_packs, 0) <= 0 or n_free < 0 or coalesce(v_rate, -1) < 0 then raise exception 'Check the quantity and rate for %', m.name; end if;
    if coalesce(v_mrp, 0) <= 0 then raise exception 'Enter the MRP for %', m.name; end if;
    if p_reason = 'purchase' and (x->>'expiry')::date <= app.today() then raise exception '% has already expired', m.name; end if;
    amt := n_packs * v_rate; g := round(amt * gr / 100, 2); n := (n_packs + n_free) * m.pack_size;
    c := (amt + case when u.gst_mode = 'regular' then 0 else g end) / n;   -- GST is a cost unless it can be claimed back
    insert into public.batches as o (org_id, unit_id, medicine_id, batch_no, expiry, mrp, unit_cost, qty)
    values (u.org_id, u.id, m.id, upper(btrim(x->>'batch_no')), (x->>'expiry')::date, v_mrp, c, n)
    on conflict (medicine_id, batch_no, expiry, mrp) do update
      set unit_cost = (o.unit_cost * o.qty + excluded.unit_cost * excluded.qty) / (o.qty + excluded.qty), qty = o.qty + excluded.qty
    returning * into b;
    insert into public.purchase_items (unit_id, purchase_id, medicine_id, batch_id, packs, free_packs, rate, mrp, gst_rate, amount)
    values (u.id, p.id, m.id, b.id, n_packs, n_free, v_rate, v_mrp, gr, amt);
    insert into public.stock_moves (org_id, unit_id, medicine_id, batch_id, delta, reason, value, ref_id, note)
    values (u.org_id, u.id, m.id, b.id, n, p_reason, round(c * n, 2), p.id, case when p_reason = 'purchase' then '' else 'Corrected bill ' || p.bill_no end);
    s_t := s_t + amt; s_g := s_g + g;
  end loop;
  update public.purchases set taxable = s_t, gst = s_g, total = s_t + s_g where id = p.id;
end $$;

create or replace function public.create_purchase(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.units; pid uuid := gen_random_uuid();
begin
  u := app.enter((p->>'unit_id')::uuid, 'store');
  if not exists (select 1 from public.suppliers where id = (p->>'supplier_id')::uuid and unit_id = u.id) then raise exception 'Choose a supplier'; end if;
  if (p->>'bill_date')::date > app.today() then raise exception 'Bill date cannot be in the future'; end if;
  perform app.assert_open(u.id, (p->>'bill_date')::date);
  insert into public.purchases (id, org_id, unit_id, supplier_id, bill_no, bill_date, taxable, gst, total)
  values (pid, u.org_id, u.id, (p->>'supplier_id')::uuid, btrim(p->>'bill_no'), (p->>'bill_date')::date, 0, 0, 0);
  perform app.receive_items(pid, p->'items', 'purchase');
  return pid;
end $$;

-- Re-derives a batch's cost from its current supplier bills and carries it into sales, returns and
-- write-offs in months that are still open, so profit reflects the corrected rate.
create function app.recost(p_batch uuid) returns void language plpgsql security definer set search_path = '' as $$
declare b public.batches; c numeric;
begin
  select * into b from public.batches where id = p_batch;
  select sum(i.amount + case when u.gst_mode = 'regular' then 0 else round(i.amount * i.gst_rate / 100, 2) end) / sum((i.packs + i.free_packs) * m.pack_size) into c
  from public.purchase_items i join public.medicines m on m.id = i.medicine_id join public.units u on u.id = i.unit_id
  join public.purchases p on p.id = i.purchase_id where i.batch_id = b.id and p.status = 'final';
  if c is null then return; end if;
  update public.batches set unit_cost = c where id = b.id returning * into b;
  update public.invoice_items x set cost = round(b.unit_cost * x.qty, 2) from public.invoices i where i.id = x.invoice_id and x.batch_id = b.id
    and not exists (select 1 from public.closings k where k.unit_id = b.unit_id and k.month = date_trunc('month', app.day(i.created_at))::date);
  update public.stock_moves v set value = round(b.unit_cost * abs(v.delta), 2) where v.batch_id = b.id and v.reason not in ('purchase','purchase_fix')
    and not exists (select 1 from public.closings k where k.unit_id = b.unit_id and k.month = date_trunc('month', app.day(v.created_at))::date);
  update public.returns r set cost = (select coalesce(sum(round(x.cost * z.qty / x.qty, 2)), 0) from public.return_items z join public.invoice_items x on x.id = z.item_id where z.return_id = r.id and z.restocked)
  where r.id in (select z.return_id from public.return_items z join public.invoice_items x on x.id = z.item_id where x.batch_id = b.id)
    and not exists (select 1 from public.closings k where k.unit_id = b.unit_id and k.month = date_trunc('month', app.day(r.created_at))::date);
end $$;

-- p = null cancels the bill; otherwise p has the full corrected bill.
create function public.fix_purchase(p_id uuid, p jsonb, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.purchases; r record; touched uuid[]; b public.batches; t uuid;
begin
  select * into o from public.purchases where id = p_id for update;
  perform app.enter(o.unit_id, 'store');
  if o.status <> 'final' then raise exception 'This purchase is already cancelled'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Enter a reason for the change'; end if;
  perform app.assert_open(o.unit_id, o.bill_date);
  perform 1 from public.batches where id in (select batch_id from public.purchase_items where purchase_id = o.id) order by id for update;
  create temp table if not exists _old (batch_id uuid, medicine_id uuid, n int, v numeric) on commit drop;
  delete from pg_temp._old where true;
  insert into pg_temp._old select i.batch_id, i.medicine_id, sum((i.packs + i.free_packs) * m.pack_size), sum(i.amount)
    from public.purchase_items i join public.medicines m on m.id = i.medicine_id where i.purchase_id = o.id group by 1, 2;
  delete from public.purchase_items where purchase_id = o.id;
  if p is null then
    update public.purchases set status = 'cancelled', change_reason = p_reason where id = o.id;
  else
    if not exists (select 1 from public.suppliers where id = (p->>'supplier_id')::uuid and unit_id = o.unit_id) then raise exception 'Choose a supplier'; end if;
    if (p->>'bill_date')::date > app.today() then raise exception 'Bill date cannot be in the future'; end if;
    perform app.assert_open(o.unit_id, (p->>'bill_date')::date);
    update public.purchases set supplier_id = (p->>'supplier_id')::uuid, bill_no = btrim(p->>'bill_no'), bill_date = (p->>'bill_date')::date, change_reason = p_reason where id = o.id;
    perform app.receive_items(o.id, p->'items', 'purchase_fix');
  end if;
  -- corrected stock is in; now take the original stock out
  for r in select * from pg_temp._old order by batch_id loop
    select * into b from public.batches where id = r.batch_id;
    if b.qty < r.n then
      raise exception 'Some of % batch % has already been sold or removed. Keep this batch, expiry and MRP, with at least % units on the bill.',
        (select name from public.medicines where id = r.medicine_id), b.batch_no,
        r.n - b.qty + coalesce((select sum((i.packs + i.free_packs) * m.pack_size) from public.purchase_items i join public.medicines m on m.id = i.medicine_id where i.purchase_id = o.id and i.batch_id = b.id), 0);
    end if;
    update public.batches set qty = qty - r.n where id = b.id;
    insert into public.stock_moves (org_id, unit_id, medicine_id, batch_id, delta, reason, value, ref_id, note)
    values (o.org_id, o.unit_id, r.medicine_id, b.id, -r.n, 'purchase_fix', round(b.unit_cost * r.n, 2), o.id, p_reason);
  end loop;
  select array_agg(distinct z) into touched from (select batch_id z from pg_temp._old union select batch_id from public.purchase_items where purchase_id = o.id) q;
  foreach t in array touched loop perform app.recost(t); end loop;
  return o.id;
end $$;

-- cancelled supplier bills must not count in the purchases report
do $$ declare d text := pg_get_functiondef('public.report(text,uuid,date,date)'::regprocedure); n text;
begin
  n := replace(d, 'where p.bill_date between $2 and $3', 'where p.status=''final'' and p.bill_date between $2 and $3');
  if n = d then raise exception 'report() changed unexpectedly'; end if;
  execute n;
end $$;

-- ---------- lab: calculations, packages, previous results ----------
-- calc: {"f":"{Total cholesterol} - {HDL cholesterol} - {Triglycerides} / 5","when":"{Triglycerides} <= 400","dp":0}
alter table test_params add column calc jsonb;
alter table results add column calc jsonb;

-- Evaluates +, -, *, / and comparisons only. Anything else is refused before it reaches SQL.
create function app.calc(p_expr text, p_vals jsonb, p_test boolean) returns text language plpgsql stable set search_path = '' as $$
declare e text := p_expr; k text; v text; out text;
begin
  for k in select distinct m[1] from regexp_matches(p_expr, '\{([^{}]+)\}', 'g') m loop
    v := p_vals->>k;
    if v is null then raise exception 'The formula mentions "%", which is not a result line of this test', k; end if;
    if v !~ '^-?[0-9]{1,12}(\.[0-9]{1,6})?$' then return null; end if;
    e := replace(e, '{' || k || '}', '(' || v || ')');
  end loop;
  if e !~ (case when p_test then '^[-0-9+*(). <>=/]+$' else '^[-0-9+*(). /]+$' end) or e ~ '-{2}|/[*]|[*]/' or length(e) > 500 then raise exception 'A formula can use only names in { }, numbers and + - * / ( )'; end if;
  e := regexp_replace(e, '([0-9]+(\.[0-9]+)?)', '\1::numeric', 'g');
  begin execute 'select (' || e || ')::text' into out;
  exception when division_by_zero then return null; when others then raise exception 'The formula is not valid: %', p_expr; end;
  return out;
end $$;

create or replace function public.save_test(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.units; tid uuid := nullif(p->>'id', '')::uuid; e jsonb; ones jsonb;
begin
  u := app.enter((p->>'unit_id')::uuid, 'lab');
  if coalesce(jsonb_array_length(p->'params'), 0) = 0 then raise exception 'Add at least one result line'; end if;
  select jsonb_object_agg(x->>'name', '1') into ones from jsonb_array_elements(p->'params') x where coalesce(x->'calc'->>'f', '') = '';
  for e in select * from jsonb_array_elements(p->'params') loop
    if coalesce(e->'calc'->>'f', '') <> '' then
      perform app.calc(e->'calc'->>'f', coalesce(ones, '{}'), false);
      if coalesce(e->'calc'->>'when', '') <> '' then perform app.calc(e->'calc'->>'when', coalesce(ones, '{}'), true)::boolean; end if;
    end if;
  end loop;
  if tid is null then
    insert into public.tests (org_id, unit_id, code, name, category, sample_type, method, price)
    values (u.org_id, u.id, upper(btrim(p->>'code')), p->>'name', p->>'category', p->>'sample_type', coalesce(p->>'method',''), (p->>'price')::numeric) returning id into tid;
  else
    update public.tests set code = upper(btrim(p->>'code')), name = p->>'name', category = p->>'category', sample_type = p->>'sample_type',
      method = coalesce(p->>'method',''), price = (p->>'price')::numeric, active = coalesce((p->>'active')::boolean, true) where id = tid and unit_id = u.id;
    if not found then raise exception 'Test not found'; end if;
    delete from public.test_params where test_id = tid;
  end if;
  insert into public.test_params (unit_id, test_id, seq, name, uom, ranges, calc)
  select u.id, tid, o, btrim(z.e->>'name'), coalesce(z.e->>'uom', ''), coalesce(z.e->'ranges', '[]'), case when coalesce(z.e->'calc'->>'f', '') <> '' then z.e->'calc' end
  from jsonb_array_elements(p->'params') with ordinality z(e, o);
  return tid;
end $$;

create table packages (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations, unit_id uuid not null references units,
  name text not null check (btrim(name) <> ''), price numeric(12,2) not null check (price >= 0), test_ids uuid[] not null check (cardinality(test_ids) > 0),
  active boolean not null default true, unique (unit_id, name)
);
alter table packages enable row level security;
revoke all on packages from anon, authenticated;
grant select on packages to authenticated; grant all on packages to service_role;
create policy read on packages for select to authenticated using (unit_id = any (array(select app.my_units())));
create trigger audit after insert or update or delete on packages for each row execute function app.audit();

create function public.save_package(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare u public.units; pid uuid := nullif(p->>'id', '')::uuid; ids uuid[];
begin
  u := app.enter((p->>'unit_id')::uuid, 'lab');
  select array_agg(t.id order by t.name) into ids from public.tests t where t.unit_id = u.id and t.id in (select value::uuid from jsonb_array_elements_text(p->'tests'));
  if ids is null then raise exception 'Choose the tests in this package'; end if;
  if pid is null then insert into public.packages (org_id, unit_id, name, price, test_ids) values (u.org_id, u.id, btrim(p->>'name'), (p->>'price')::numeric, ids) returning id into pid;
  else update public.packages set name = btrim(p->>'name'), price = (p->>'price')::numeric, test_ids = ids, active = coalesce((p->>'active')::boolean, true) where id = pid and unit_id = u.id;
    if not found then raise exception 'Package not found'; end if; end if;
  return pid;
end $$;

create or replace function public.create_booking(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.units; c public.customers; t public.tests; k public.packages; x record; inv uuid := gen_random_uuid(); bid uuid := gen_random_uuid(); n int := 0; tn int := 0;
  d numeric := round(coalesce((p->>'discount_pct')::numeric, 0), 2); a numeric; s_g numeric := 0; s_a numeric := 0; tot numeric; yrs int;
  doc text := btrim(coalesce(p->>'doctor_name', '')); used uuid[] := '{}'; tid uuid;
begin
  u := app.enter((p->>'unit_id')::uuid, 'lab');
  perform pg_advisory_xact_lock(hashtextextended(p->>'client_ref', 0));
  select b.id into x from public.bookings b join public.invoices i on i.id = b.invoice_id where i.unit_id = u.id and i.client_ref = (p->>'client_ref')::uuid;
  if found then return x.id; end if;
  select * into c from public.customers where id = (p->>'customer_id')::uuid and org_id = u.org_id;
  if c.id is null then raise exception 'Choose a patient'; end if;
  if c.age is null or c.gender is null then raise exception 'Add the patient''s age and gender: normal ranges depend on them'; end if;
  if d < 0 or d > 100 then raise exception 'Discount must be between 0 and 100'; end if;
  if coalesce(jsonb_array_length(p->'tests'), 0) + coalesce(jsonb_array_length(p->'packages'), 0) = 0 then raise exception 'Add at least one test'; end if;
  yrs := c.age + extract(year from age(app.today(), c.age_on))::int;
  insert into public.invoices (id, org_id, unit_id, kind, number, client_ref, customer_id, customer_name, customer_phone, customer_address,
    doctor_name, gst_mode, gross, discount, taxable, cgst, sgst, round_off, total, created_by_name)
  values (inv, u.org_id, u.id, 'lab', u.invoice_prefix || '/' || app.fy() || '/' || lpad(app.next_no(u.id, 'invoice', app.fy())::text, 5, '0'),
    (p->>'client_ref')::uuid, c.id, c.name, c.phone, c.address, doc, u.gst_mode, 0, 0, 0, 0, 0, 0, 0, (select name from public.members where user_id = auth.uid()));
  insert into public.bookings (id, org_id, unit_id, number, invoice_id, customer_id, patient_age, patient_gender, referred_by, remarks)
  values (bid, u.org_id, u.id, 'B' || app.fy() || '-' || lpad(app.next_no(u.id, 'booking', app.fy())::text, 5, '0'), inv, c.id, yrs, c.gender, doc, coalesce(p->>'remarks', ''));
  -- one bill line per package or single test; one set of results per test. Diagnostic services carry no GST.
  for x in select value::uuid id, true pkg from jsonb_array_elements_text(coalesce(p->'packages', '[]')) union select value::uuid, false from jsonb_array_elements_text(coalesce(p->'tests', '[]')) order by 2 desc loop
    n := n + 1;
    if x.pkg then
      select * into k from public.packages where id = x.id and unit_id = u.id and active;
      if k.id is null then raise exception 'Package not found'; end if;
      a := round(k.price * (100 - d) / 100, 2); s_g := s_g + k.price;
      insert into public.invoice_items (unit_id, invoice_id, seq, description, hsn, mrp, qty, discount_pct, gross, amount, taxable, gst)
      values (u.id, inv, n, k.name || ' (' || (select string_agg(name, ', ' order by name) from public.tests where id = any (k.test_ids)) || ')', '9993', k.price, 1, d, k.price, a, a, 0);
    else
      select * into t from public.tests where id = x.id and unit_id = u.id and active;
      if t.id is null then raise exception 'Test not found'; end if;
      a := round(t.price * (100 - d) / 100, 2); s_g := s_g + t.price;
      insert into public.invoice_items (unit_id, invoice_id, seq, test_id, description, hsn, mrp, qty, discount_pct, gross, amount, taxable, gst)
      values (u.id, inv, n, t.id, t.name, '9993', t.price, 1, d, t.price, a, a, 0);
    end if;
    s_a := s_a + a;
    foreach tid in array case when x.pkg then k.test_ids else array[x.id] end loop
      select * into t from public.tests where id = tid;
      if tid = any (used) then raise exception '% is on this booking twice. Remove the single test or one of the packages.', t.name; end if;
      used := used || tid; tn := tn + 1;
      insert into public.results (unit_id, booking_id, test_id, test_name, category, method, tseq, seq, name, uom, lo, hi, ref_text, calc)
      select u.id, bid, t.id, t.name, t.category, t.method, tn, tp.seq, tp.name, tp.uom, (r.e->>'lo')::numeric, (r.e->>'hi')::numeric, coalesce(r.e->>'text', ''), tp.calc
      from public.test_params tp left join lateral (select e from jsonb_array_elements(tp.ranges) with ordinality z(e, o)
        where coalesce(e->>'g', 'A') in ('A', c.gender) and yrs between coalesce((e->>'amin')::int, 0) and coalesce((e->>'amax')::int, 200) order by o limit 1) r on true where tp.test_id = t.id;
    end loop;
  end loop;
  tot := round(s_a, 0);
  update public.invoices set gross = s_g, discount = s_g - s_a, taxable = s_a, round_off = tot - s_a, total = tot where id = inv;
  perform app.take_payments(inv, p->'payments');
  if doc <> '' then insert into public.doctors (org_id, name) values (u.org_id, doc) on conflict do nothing; end if;
  return bid;
end $$;

create or replace function public.save_results(p_booking uuid, p_values jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; r public.results; v text; f text; vals jsonb; ok boolean; pass int;
begin
  select * into b from public.bookings where id = p_booking for update;
  perform app.enter(b.unit_id, 'lab');
  if b.status not in ('collected','processing','entered') then raise exception 'Results cannot be edited while the booking is %', b.status; end if;
  if exists (select 1 from jsonb_array_elements(p_values) x where not exists (select 1 from public.results where id = (x->>'id')::uuid and booking_id = b.id)) then raise exception 'Result line not found'; end if;
  for pass in 1..2 loop   -- typed values first, then the lines calculated from them
    for r in select * from public.results where booking_id = b.id and (calc is not null) = (pass = 2) order by tseq, seq loop
      select btrim(coalesce(x->>'value', '')) into v from jsonb_array_elements(p_values) x where (x->>'id')::uuid = r.id;
      v := coalesce(v, r.value);
      if pass = 2 then
        select jsonb_object_agg(name, value) into vals from public.results where booking_id = b.id and test_id = r.test_id and calc is null;
        ok := coalesce(r.calc->>'when', '') = '' or coalesce(app.calc(r.calc->>'when', vals, true)::boolean, false);
        -- where the formula does not apply (such as LDL with high triglycerides) a measured value can be typed instead
        if ok then v := coalesce(round(app.calc(r.calc->>'f', vals, false)::numeric, coalesce((r.calc->>'dp')::int, 1))::text, ''); 
        elsif r.calc->>'auto' = 'true' and v = r.value then v := ''; end if;
        update public.results set calc = calc || jsonb_build_object('auto', ok) where id = r.id and (calc->>'auto')::boolean is distinct from ok;
      end if;
      f := '';
      if v ~ '^-?[0-9]+(\.[0-9]+)?$' then f := case when v::numeric < r.lo then 'L' when v::numeric > r.hi then 'H' else '' end; end if;
      if v <> r.value or f <> r.flag then update public.results set value = v, flag = f, entered_by = auth.uid(), entered_at = now() where id = r.id; end if;
    end loop;
  end loop;
  update public.bookings set status = case when exists (select 1 from public.results where booking_id = b.id and value = '') then 'processing' else 'entered' end where id = b.id;
end $$;

-- The same patient's last signed value for each result line, before this booking.
create function public.previous_results(p_booking uuid) returns table (id uuid, value text, day date) language sql stable set search_path = '' as $$
  select r.id, o.value, app.day(o.created_at) from public.results r join public.bookings b on b.id = r.booking_id
  cross join lateral (select x.value, y.created_at from public.results x join public.bookings y on y.id = x.booking_id
    where y.customer_id = b.customer_id and y.unit_id = b.unit_id and y.status in ('verified','delivered') and y.created_at < b.created_at
      and x.test_id = r.test_id and x.name = r.name and x.uom = r.uom and x.value <> '' order by y.created_at desc limit 1) o
  where r.booking_id = p_booking
$$;

do $$ declare d text := pg_get_functiondef('public.verify_report(uuid)'::regprocedure); n text;
begin
  n := replace(d, '(select jsonb_agg(to_jsonb(r) order by r.tseq, r.seq) from public.results r where r.booking_id = b.id)',
    '(select jsonb_agg(to_jsonb(r) || jsonb_build_object(''prev'', o.value, ''prev_day'', o.day) order by r.tseq, r.seq) from public.results r left join public.previous_results(b.id) o on o.id = r.id where r.booking_id = b.id)');
  if n = d then raise exception 'verify_report() changed unexpectedly'; end if;
  execute n;
end $$;

-- ---------- reminders ----------
create function public.set_refill(p_invoice uuid, p_day date) returns void language plpgsql security definer set search_path = '' as $$
declare i public.invoices;
begin
  select * into i from public.invoices where id = p_invoice;
  perform app.enter(i.unit_id, 'store');
  if i.customer_id is null or i.status <> 'final' then raise exception 'Refill reminders need a live bill with a saved customer'; end if;
  if p_day is not null and p_day <= app.today() then raise exception 'Choose a future date'; end if;
  update public.invoices set refill_on = p_day where id = i.id;
end $$;

create or replace function public.log_message(p_kind text, p_ref uuid, p_channel text) returns json
language plpgsql security definer set search_path = '' as $$
declare un uuid; cu uuid; mid uuid; u public.units; c public.customers; i public.invoices;
begin
  if p_kind = 'report' then
    select b.unit_id, b.customer_id into un, cu from public.bookings b where b.id = p_ref and b.status in ('verified','delivered');
    if un is null then raise exception 'Only a verified report can be shared'; end if;
  else
    select * into i from public.invoices where id = p_ref and status = 'final'; un := i.unit_id; cu := i.customer_id;
  end if;
  u := app.enter(un, null);
  if p_kind = 'due' and i.due <= 0 then raise exception 'Nothing is due on this bill'; end if;
  if p_kind = 'refill' and i.refill_on is null then raise exception 'No refill date is set on this bill'; end if;
  if p_kind in ('due','refill') and p_channel <> 'manual' then raise exception 'Reminders are sent manually'; end if;
  select * into c from public.customers where id = cu;
  if c.phone is null then raise exception 'Add the customer''s phone number first'; end if;
  if p_kind in ('due','refill') and not c.wa_reminders then raise exception 'The customer has not agreed to reminders. Record their consent on the customer page first.'; end if;
  if p_kind not in ('due','refill') and not c.wa_consent then raise exception 'The customer has not agreed to WhatsApp messages. Record their consent on the customer page first.'; end if;
  insert into public.messages (org_id, unit_id, customer_id, phone, kind, ref_id, channel, status)
  values (u.org_id, u.id, cu, c.phone, p_kind, p_ref, p_channel, case p_channel when 'api' then 'queued' else 'opened' end) returning id into mid;
  if p_kind = 'report' then update public.bookings set status = 'delivered' where id = p_ref and status = 'verified'; end if;
  return json_build_object('id', mid, 'phone', c.phone, 'unit_id', u.id, 'org_id', u.org_id, 'wa_phone_id', u.wa_phone_id, 'unit', u.name);
end $$;

create function public.reminders() returns json language sql stable set search_path = '' as $$
select json_build_object(
  'due', (select coalesce(json_agg(x order by x.created_at), '[]') from (select i.id, i.number, i.customer_id, i.customer_name name, c.phone, c.wa_reminders ok, i.due, i.created_at,
      (select max(m.created_at) from public.messages m where m.ref_id = i.id and m.kind = 'due') last
    from public.invoices i join public.customers c on c.id = i.customer_id where i.due > 0 order by i.created_at limit 200) x),
  'refill', (select coalesce(json_agg(x order by x.refill_on), '[]') from (select i.id, i.number, i.customer_id, i.customer_name name, c.phone, c.wa_reminders ok, i.refill_on
    from public.invoices i join public.customers c on c.id = i.customer_id where i.status = 'final' and i.refill_on <= app.today() + 3 and i.refill_on >= app.today() - 30
      and not exists (select 1 from public.messages m where m.ref_id = i.id and m.kind = 'refill' and app.day(m.created_at) >= i.refill_on - 3) order by i.refill_on limit 200) x))
$$;

-- packages belong in the backup too
do $$ declare d text := pg_get_functiondef('app.backup(uuid)'::regprocedure); n text;
begin n := replace(d, '''tests'',''bookings''', '''tests'',''packages'',''bookings'''); if n = d then raise exception 'backup() changed unexpectedly'; end if; execute n; end $$;

revoke execute on function app.receive_items(uuid, jsonb, text), app.recost(uuid), app.calc(text, jsonb, boolean) from public;
revoke execute on function public.fix_purchase(uuid, jsonb, text), public.save_package(jsonb), public.previous_results(uuid), public.set_refill(uuid, date), public.reminders() from public, anon;
grant execute on function public.fix_purchase(uuid, jsonb, text), public.save_package(jsonb), public.previous_results(uuid), public.set_refill(uuid, date), public.reminders() to authenticated;
