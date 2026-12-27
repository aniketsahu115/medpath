-- Transactional operations. Each runs as one database transaction: all of it happens or none of it.
create function app.enter(p_unit uuid, p_kind text) returns public.units
language plpgsql stable security definer set search_path = '' as $$
declare u public.units;
begin
  select * into u from public.units where id = p_unit and id in (select app.my_units());
  if u.id is null then raise exception 'You do not have access to this unit'; end if;
  if p_kind is not null and u.kind <> p_kind then raise exception 'This action is not available for this unit'; end if;
  return u;
end $$;

create function app.take_payments(p_inv uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.invoices; x jsonb; a numeric;
begin
  select * into i from public.invoices where id = p_inv for update;
  for x in select * from jsonb_array_elements(coalesce(p, '[]')) loop
    a := round((x->>'amount')::numeric, 2);
    if a <= 0 then raise exception 'Payment must be more than zero'; end if;
    if a > i.total - i.returned - i.paid then raise exception 'Payment is more than the amount due'; end if;
    insert into public.payments (org_id, unit_id, invoice_id, amount, mode, reference)
    values (i.org_id, i.unit_id, i.id, a, x->>'mode', coalesce(x->>'reference', ''));
    update public.invoices set paid = paid + a where id = i.id returning * into i;
  end loop;
end $$;

create function public.create_sale(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.units; c public.customers; m public.medicines; b public.batches; x jsonb;
  inv uuid := gen_random_uuid(); n int := 0; q int; d numeric; g numeric; a numeric; t numeric; r numeric;
  s_gross numeric := 0; s_amt numeric := 0; s_tax numeric := 0; s_gst numeric := 0; tot numeric;
  cname text := btrim(coalesce(p->>'customer_name', '')); doc text := btrim(coalesce(p->>'doctor_name', ''));
  daddr text := btrim(coalesce(p->>'doctor_address', '')); caddr text := '';
begin
  u := app.enter((p->>'unit_id')::uuid, 'store');
  -- a double tap or network retry returns the first bill instead of creating a second
  perform pg_advisory_xact_lock(hashtextextended(p->>'client_ref', 0));
  select id into inv from public.invoices where unit_id = u.id and client_ref = (p->>'client_ref')::uuid;
  if found then return inv; end if;
  inv := gen_random_uuid();
  if coalesce(jsonb_array_length(p->'items'), 0) = 0 then raise exception 'Add at least one medicine'; end if;
  if nullif(p->>'customer_id', '') is not null then
    select * into c from public.customers where id = (p->>'customer_id')::uuid and org_id = u.org_id;
    if c.id is null then raise exception 'Customer not found'; end if;
    cname := c.name; caddr := c.address;
  end if;
  -- lock batches in a fixed order so two counters cannot deadlock or oversell
  perform 1 from public.batches where unit_id = u.id
    and id in (select (e->>'batch_id')::uuid from jsonb_array_elements(p->'items') e) order by id for update;

  insert into public.invoices (id, org_id, unit_id, kind, number, client_ref, customer_id, customer_name, customer_phone,
    customer_address, doctor_name, doctor_address, gst_mode, gross, discount, taxable, cgst, sgst, round_off, total, created_by_name)
  values (inv, u.org_id, u.id, 'sale', u.invoice_prefix || '/' || app.fy() || '/' || lpad(app.next_no(u.id, 'invoice', app.fy())::text, 5, '0'),
    (p->>'client_ref')::uuid, c.id, coalesce(nullif(cname, ''), 'Walk-in'), c.phone, caddr, doc, daddr, u.gst_mode, 0, 0, 0, 0, 0, 0, 0,
    (select name from public.members where user_id = auth.uid()));

  for x in select * from jsonb_array_elements(p->'items') loop
    n := n + 1; q := (x->>'qty')::int; d := round(coalesce((x->>'discount_pct')::numeric, 0), 2);
    select * into b from public.batches where id = (x->>'batch_id')::uuid and unit_id = u.id;
    if b.id is null then raise exception 'Batch not found'; end if;
    select * into m from public.medicines where id = b.medicine_id;
    if q is null or q <= 0 then raise exception 'Enter a quantity for %', m.name; end if;
    if d < 0 or d > 100 then raise exception 'Discount must be between 0 and 100'; end if;
    if b.expiry <= app.today() then raise exception '% batch % has expired and cannot be sold', m.name, b.batch_no; end if;
    if b.qty < q then raise exception 'Only % left of % batch %', b.qty, m.name, b.batch_no; end if;
    if m.schedule <> 'OTC' and (cname = '' or doc = '') then
      raise exception '% is a Schedule % medicine: patient and doctor names are required', m.name, m.schedule; end if;
    if m.schedule in ('H1','X') and daddr = '' then
      raise exception '% is a Schedule % medicine: the doctor''s address is required', m.name, m.schedule; end if;
    g := round(b.mrp * q / m.pack_size, 2);
    a := round(g * (100 - d) / 100, 2);
    r := case when u.gst_mode = 'regular' then m.gst_rate else 0 end;
    t := round(a * 100 / (100 + r), 2);          -- MRP already includes GST
    insert into public.invoice_items (unit_id, invoice_id, seq, medicine_id, batch_id, description, hsn, manufacturer, schedule,
      batch_no, expiry, mrp, pack_size, qty, discount_pct, gross, amount, gst_rate, taxable, gst, cost)
    values (u.id, inv, n, m.id, b.id, m.name, m.hsn, m.manufacturer, m.schedule, b.batch_no, b.expiry, b.mrp, m.pack_size, q, d,
      g, a, r, t, a - t, round(b.unit_cost * q, 2));
    update public.batches set qty = qty - q where id = b.id;
    insert into public.stock_moves (org_id, unit_id, medicine_id, batch_id, delta, reason, value, ref_id)
    values (u.org_id, u.id, m.id, b.id, -q, 'sale', round(b.unit_cost * q, 2), inv);
    s_gross := s_gross + g; s_amt := s_amt + a; s_tax := s_tax + t; s_gst := s_gst + (a - t);
  end loop;
  tot := round(s_amt, 0);
  update public.invoices set gross = s_gross, discount = s_gross - s_amt, taxable = s_tax, cgst = round(s_gst / 2, 2),
    sgst = s_gst - round(s_gst / 2, 2), round_off = tot - s_amt, total = tot where id = inv;
  perform app.take_payments(inv, p->'payments');
  if c.id is null and (select due from public.invoices where id = inv) > 0 then
    raise exception 'Choose a saved customer to give credit'; end if;
  if doc <> '' then
    insert into public.doctors (org_id, name, address) values (u.org_id, doc, daddr)
    on conflict (org_id, name) do update set address = excluded.address where public.doctors.address = '' and excluded.address <> '';
  end if;
  return inv;
end $$;

create function public.add_payment(p_invoice uuid, p_amount numeric, p_mode text, p_reference text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare i public.invoices;
begin
  select * into i from public.invoices where id = p_invoice;
  perform app.enter(i.unit_id, null);
  if i.status <> 'final' then raise exception 'This bill is cancelled'; end if;
  perform app.take_payments(i.id, jsonb_build_array(jsonb_build_object('amount', p_amount, 'mode', p_mode, 'reference', p_reference)));
end $$;

create function public.return_sale(p_invoice uuid, p_items jsonb, p_mode text, p_restock boolean, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.invoices; it public.invoice_items; x jsonb; q int; a numeric; rid uuid := gen_random_uuid();
  s_a numeric := 0; s_g numeric := 0; s_c numeric := 0; refund numeric; done boolean;
begin
  select * into i from public.invoices where id = p_invoice for update;
  perform app.enter(i.unit_id, 'store');
  if i.status <> 'final' then raise exception 'This bill is cancelled'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Enter a reason for the return'; end if;
  insert into public.returns (id, org_id, unit_id, invoice_id, number, amount, gst, cost, refunded, reason)
  values (rid, i.org_id, i.unit_id, i.id, 'R/' || app.fy() || '/' || lpad(app.next_no(i.unit_id, 'return', app.fy())::text, 5, '0'), 0, 0, 0, 0, p_reason);
  for x in select * from jsonb_array_elements(p_items) loop
    q := (x->>'qty')::int; continue when coalesce(q, 0) = 0;
    select * into it from public.invoice_items where id = (x->>'item_id')::uuid and invoice_id = i.id for update;
    if it.id is null or q < 0 or q > it.qty - it.returned_qty then raise exception 'Return quantity is more than what was sold'; end if;
    -- cumulative rounding, so partial returns always add up to the original line
    a := round(it.amount * (it.returned_qty + q) / it.qty, 2) - round(it.amount * it.returned_qty / it.qty, 2);
    s_a := s_a + a;
    s_g := s_g + round(it.gst * (it.returned_qty + q) / it.qty, 2) - round(it.gst * it.returned_qty / it.qty, 2);
    update public.invoice_items set returned_qty = returned_qty + q where id = it.id;
    insert into public.return_items (unit_id, return_id, item_id, qty, amount, restocked) values (i.unit_id, rid, it.id, q, a, p_restock);
    if p_restock then
      a := round(it.cost * q / it.qty, 2); s_c := s_c + a;
      update public.batches set qty = qty + q where id = it.batch_id;
      insert into public.stock_moves (org_id, unit_id, medicine_id, batch_id, delta, reason, value, ref_id, note)
      values (i.org_id, i.unit_id, it.medicine_id, it.batch_id, q, 'sale_return', a, i.id, p_reason);
    end if;
  end loop;
  if s_a = 0 and s_c = 0 then raise exception 'Choose at least one item to return'; end if;
  select bool_and(returned_qty = qty) into done from public.invoice_items where invoice_id = i.id;
  s_a := case when done then i.total - i.returned else least(s_a, i.total - i.returned) end;
  refund := greatest(0, i.paid - (i.total - i.returned - s_a));   -- unpaid dues shrink first
  if refund > 0 then
    insert into public.payments (org_id, unit_id, invoice_id, amount, mode, reference) values (i.org_id, i.unit_id, i.id, -refund, p_mode, 'Return refund');
  end if;
  update public.invoices set returned = returned + s_a, paid = paid - refund where id = i.id;
  update public.returns set amount = s_a, gst = s_g, cost = s_c, refunded = refund where id = rid;
  return rid;
end $$;

create function public.cancel_invoice(p_invoice uuid, p_reason text, p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.invoices; it public.invoice_items; b public.bookings;
begin
  select * into i from public.invoices where id = p_invoice for update;
  perform app.enter(i.unit_id, null);
  if app.role() <> 'owner' then raise exception 'Only the owner can cancel a bill'; end if;
  if i.status <> 'final' then raise exception 'This bill is already cancelled'; end if;
  if i.returned > 0 then raise exception 'Items were already returned on this bill, so it cannot be cancelled'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Enter a reason for cancelling'; end if;
  perform app.assert_open(i.unit_id, app.day(i.created_at));
  if i.kind = 'lab' then
    select * into b from public.bookings where invoice_id = i.id for update;
    if exists (select 1 from public.lab_reports where booking_id = b.id) then
      raise exception 'A report was already issued for this booking, so it cannot be cancelled'; end if;
    update public.bookings set status = 'cancelled' where id = b.id;
  end if;
  for it in select * from public.invoice_items where invoice_id = i.id and batch_id is not null order by batch_id loop
    update public.batches set qty = qty + it.qty where id = it.batch_id;
    insert into public.stock_moves (org_id, unit_id, medicine_id, batch_id, delta, reason, value, ref_id, note)
    values (i.org_id, i.unit_id, it.medicine_id, it.batch_id, it.qty, 'cancel', it.cost, i.id, p_reason);
  end loop;
  if i.paid > 0 then
    insert into public.payments (org_id, unit_id, invoice_id, amount, mode, reference) values (i.org_id, i.unit_id, i.id, -i.paid, p_mode, 'Bill cancelled');
  end if;
  update public.invoices set status = 'cancelled', cancel_reason = p_reason, paid = 0 where id = i.id;
end $$;

create function public.create_purchase(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.units; m public.medicines; b public.batches; x jsonb; pid uuid := gen_random_uuid();
  packs int; free int; rate numeric; v_mrp numeric; gr numeric; amt numeric; n int; cost numeric; s_t numeric := 0; s_g numeric := 0; g numeric;
begin
  u := app.enter((p->>'unit_id')::uuid, 'store');
  if not exists (select 1 from public.suppliers where id = (p->>'supplier_id')::uuid and unit_id = u.id) then raise exception 'Choose a supplier'; end if;
  if coalesce(jsonb_array_length(p->'items'), 0) = 0 then raise exception 'Add at least one medicine'; end if;
  if (p->>'bill_date')::date > app.today() then raise exception 'Bill date cannot be in the future'; end if;
  perform app.assert_open(u.id, (p->>'bill_date')::date);
  insert into public.purchases (id, org_id, unit_id, supplier_id, bill_no, bill_date, taxable, gst, total)
  values (pid, u.org_id, u.id, (p->>'supplier_id')::uuid, p->>'bill_no', (p->>'bill_date')::date, 0, 0, 0);
  for x in select * from jsonb_array_elements(p->'items') loop
    select * into m from public.medicines where id = (x->>'medicine_id')::uuid and unit_id = u.id;
    if m.id is null then raise exception 'Medicine not found'; end if;
    packs := (x->>'packs')::int; free := coalesce((x->>'free_packs')::int, 0); rate := round((x->>'rate')::numeric, 2);
    v_mrp := round((x->>'mrp')::numeric, 2); gr := coalesce((x->>'gst_rate')::numeric, m.gst_rate);
    if coalesce(packs, 0) <= 0 or free < 0 or coalesce(rate, -1) < 0 then raise exception 'Check the quantity and rate for %', m.name; end if;
    if coalesce(v_mrp, 0) <= 0 then raise exception 'Enter the MRP for %', m.name; end if;
    if (x->>'expiry')::date <= app.today() then raise exception '% has already expired', m.name; end if;
    amt := packs * rate; g := round(amt * gr / 100, 2); n := (packs + free) * m.pack_size;
    -- GST paid is a cost unless the store can claim it back
    cost := (amt + case when u.gst_mode = 'regular' then 0 else g end) / n;
    insert into public.batches as o (org_id, unit_id, medicine_id, batch_no, expiry, mrp, unit_cost, qty)
    values (u.org_id, u.id, m.id, upper(btrim(x->>'batch_no')), (x->>'expiry')::date, v_mrp, cost, n)
    on conflict (medicine_id, batch_no, expiry, mrp) do update
      set unit_cost = (o.unit_cost * o.qty + excluded.unit_cost * excluded.qty) / (o.qty + excluded.qty), qty = o.qty + excluded.qty
    returning * into b;
    insert into public.purchase_items (unit_id, purchase_id, medicine_id, batch_id, packs, free_packs, rate, mrp, gst_rate, amount)
    values (u.id, pid, m.id, b.id, packs, free, rate, v_mrp, gr, amt);
    insert into public.stock_moves (org_id, unit_id, medicine_id, batch_id, delta, reason, value, ref_id)
    values (u.org_id, u.id, m.id, b.id, n, 'purchase', round(cost * n, 2), pid);
    s_t := s_t + amt; s_g := s_g + g;
  end loop;
  update public.purchases set taxable = s_t, gst = s_g, total = s_t + s_g where id = pid;
  return pid;
end $$;

create function public.adjust_stock(p_batch uuid, p_delta int, p_reason text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.batches;
begin
  select * into b from public.batches where id = p_batch for update;
  perform app.enter(b.unit_id, 'store');
  if p_reason not in ('damage','expired','count','supplier_return') then raise exception 'Choose a reason'; end if;
  if p_reason <> 'count' and p_delta > 0 then raise exception 'This reason can only reduce stock'; end if;
  if btrim(coalesce(p_note, '')) = '' then raise exception 'Enter a note for this change'; end if;
  if coalesce(p_delta, 0) = 0 then raise exception 'Enter a quantity'; end if;
  if b.qty + p_delta < 0 then raise exception 'Only % in stock', b.qty; end if;
  update public.batches set qty = qty + p_delta where id = b.id;
  insert into public.stock_moves (org_id, unit_id, medicine_id, batch_id, delta, reason, value, note)
  values (b.org_id, b.unit_id, b.medicine_id, b.id, p_delta, p_reason, round(b.unit_cost * abs(p_delta), 2), p_note);
end $$;

-- ---------- pathology ----------
create function public.save_test(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.units; tid uuid := nullif(p->>'id', '')::uuid;
begin
  u := app.enter((p->>'unit_id')::uuid, 'lab');
  if tid is null then
    insert into public.tests (org_id, unit_id, code, name, category, sample_type, method, price)
    values (u.org_id, u.id, upper(btrim(p->>'code')), p->>'name', p->>'category', p->>'sample_type', coalesce(p->>'method',''), (p->>'price')::numeric) returning id into tid;
  else
    update public.tests set code = upper(btrim(p->>'code')), name = p->>'name', category = p->>'category', sample_type = p->>'sample_type',
      method = coalesce(p->>'method',''), price = (p->>'price')::numeric, active = coalesce((p->>'active')::boolean, true)
    where id = tid and unit_id = u.id;
    if not found then raise exception 'Test not found'; end if;
    delete from public.test_params where test_id = tid;
  end if;
  if coalesce(jsonb_array_length(p->'params'), 0) = 0 then raise exception 'Add at least one result line'; end if;
  insert into public.test_params (unit_id, test_id, seq, name, uom, ranges)
  select u.id, tid, o, e->>'name', coalesce(e->>'uom', ''), coalesce(e->'ranges', '[]') from jsonb_array_elements(p->'params') with ordinality z(e, o);
  return tid;
end $$;

create function public.create_booking(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.units; c public.customers; t public.tests; x record; inv uuid := gen_random_uuid(); bid uuid := gen_random_uuid(); n int := 0;
  d numeric := round(coalesce((p->>'discount_pct')::numeric, 0), 2); a numeric; s_g numeric := 0; s_a numeric := 0; tot numeric; yrs int;
  doc text := btrim(coalesce(p->>'doctor_name', ''));
begin
  u := app.enter((p->>'unit_id')::uuid, 'lab');
  perform pg_advisory_xact_lock(hashtextextended(p->>'client_ref', 0));
  select b.id into x from public.bookings b join public.invoices i on i.id = b.invoice_id where i.unit_id = u.id and i.client_ref = (p->>'client_ref')::uuid;
  if found then return x.id; end if;
  select * into c from public.customers where id = (p->>'customer_id')::uuid and org_id = u.org_id;
  if c.id is null then raise exception 'Choose a patient'; end if;
  if c.age is null or c.gender is null then raise exception 'Add the patient''s age and gender: normal ranges depend on them'; end if;
  if d < 0 or d > 100 then raise exception 'Discount must be between 0 and 100'; end if;
  if coalesce(jsonb_array_length(p->'tests'), 0) = 0 then raise exception 'Add at least one test'; end if;
  yrs := c.age + extract(year from age(app.today(), c.age_on))::int;
  insert into public.invoices (id, org_id, unit_id, kind, number, client_ref, customer_id, customer_name, customer_phone, customer_address,
    doctor_name, gst_mode, gross, discount, taxable, cgst, sgst, round_off, total, created_by_name)
  values (inv, u.org_id, u.id, 'lab', u.invoice_prefix || '/' || app.fy() || '/' || lpad(app.next_no(u.id, 'invoice', app.fy())::text, 5, '0'),
    (p->>'client_ref')::uuid, c.id, c.name, c.phone, c.address, doc, u.gst_mode, 0, 0, 0, 0, 0, 0, 0,
    (select name from public.members where user_id = auth.uid()));
  insert into public.bookings (id, org_id, unit_id, number, invoice_id, customer_id, patient_age, patient_gender, referred_by, remarks)
  values (bid, u.org_id, u.id, 'B' || app.fy() || '-' || lpad(app.next_no(u.id, 'booking', app.fy())::text, 5, '0'), inv, c.id, yrs, c.gender, doc, coalesce(p->>'remarks', ''));
  for x in select distinct value::uuid id from jsonb_array_elements_text(p->'tests') loop
    select * into t from public.tests where id = x.id and unit_id = u.id and active;
    if t.id is null then raise exception 'Test not found'; end if;
    n := n + 1; a := round(t.price * (100 - d) / 100, 2);
    -- diagnostic services are billed without GST; confirm with the client's accountant
    insert into public.invoice_items (unit_id, invoice_id, seq, test_id, description, hsn, mrp, qty, discount_pct, gross, amount, taxable, gst)
    values (u.id, inv, n, t.id, t.name, '9993', t.price, 1, d, t.price, a, a, 0);
    s_g := s_g + t.price; s_a := s_a + a;
    insert into public.results (unit_id, booking_id, test_id, test_name, category, method, tseq, seq, name, uom, lo, hi, ref_text)
    select u.id, bid, t.id, t.name, t.category, t.method, n, tp.seq, tp.name, tp.uom, (r.e->>'lo')::numeric, (r.e->>'hi')::numeric, coalesce(r.e->>'text', '')
    from public.test_params tp left join lateral (
      select e from jsonb_array_elements(tp.ranges) with ordinality z(e, o)
      where coalesce(e->>'g', 'A') in ('A', c.gender) and yrs between coalesce((e->>'amin')::int, 0) and coalesce((e->>'amax')::int, 200)
      order by o limit 1) r on true where tp.test_id = t.id;
  end loop;
  tot := round(s_a, 0);
  update public.invoices set gross = s_g, discount = s_g - s_a, taxable = s_a, round_off = tot - s_a, total = tot where id = inv;
  perform app.take_payments(inv, p->'payments');
  if doc <> '' then insert into public.doctors (org_id, name) values (u.org_id, doc) on conflict do nothing; end if;
  return bid;
end $$;

create function public.advance_sample(p_booking uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = p_booking for update;
  perform app.enter(b.unit_id, 'lab');
  if (b.status, p_status) not in (('booked','collected'), ('collected','processing'), ('verified','delivered')) then
    raise exception 'A % sample cannot be marked %', b.status, p_status; end if;
  update public.bookings set status = p_status,
    sample_no = case when p_status = 'collected' then 'S' || to_char(app.today(), 'YYMMDD') || '-' || lpad(app.next_no(b.unit_id, 'sample', to_char(app.today(), 'YYMMDD'))::text, 3, '0') else sample_no end,
    collected_at = case when p_status = 'collected' then now() else collected_at end
  where id = b.id;
end $$;

create function public.save_results(p_booking uuid, p_values jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; x jsonb; r public.results; v text; f text;
begin
  select * into b from public.bookings where id = p_booking for update;
  perform app.enter(b.unit_id, 'lab');
  if b.status not in ('collected','processing','entered') then raise exception 'Results cannot be edited while the booking is %', b.status; end if;
  for x in select * from jsonb_array_elements(p_values) loop
    select * into r from public.results where id = (x->>'id')::uuid and booking_id = b.id;
    if r.id is null then raise exception 'Result line not found'; end if;
    v := btrim(coalesce(x->>'value', '')); f := '';
    if v ~ '^-?[0-9]+(\.[0-9]+)?$' then
      f := case when v::numeric < r.lo then 'L' when v::numeric > r.hi then 'H' else '' end;
    end if;
    if v <> r.value then update public.results set value = v, flag = f, entered_by = auth.uid(), entered_at = now() where id = r.id; end if;
  end loop;
  update public.bookings set status = case when exists (select 1 from public.results where booking_id = b.id and value = '') then 'processing' else 'entered' end where id = b.id;
end $$;

create function public.verify_report(p_booking uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; m public.members; rid uuid;
begin
  select * into b from public.bookings where id = p_booking for update;
  perform app.enter(b.unit_id, 'lab');
  select * into m from public.members where user_id = auth.uid() and active;
  if not m.can_verify then raise exception 'Only an authorised signatory can verify reports'; end if;
  if b.status <> 'entered' then raise exception 'All results must be entered before verification'; end if;
  insert into public.lab_reports (org_id, unit_id, booking_id, version, verified_by, snapshot)
  select b.org_id, b.unit_id, b.id, coalesce((select max(version) from public.lab_reports where booking_id = b.id), 0) + 1, m.user_id,
    jsonb_build_object('unit', to_jsonb(u) - 'wa_phone_id', 'booking', to_jsonb(b), 'patient', jsonb_build_object('name', c.name, 'code', c.code, 'phone', c.phone),
      'signatory', jsonb_build_object('name', m.name, 'qualification', m.qualification, 'reg_no', m.reg_no),
      'results', (select jsonb_agg(to_jsonb(r) order by r.tseq, r.seq) from public.results r where r.booking_id = b.id))
  from public.units u, public.customers c where u.id = b.unit_id and c.id = b.customer_id returning id into rid;
  update public.bookings set status = 'verified' where id = b.id;
  return rid;
end $$;

create function public.reopen_report(p_booking uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = p_booking for update;
  perform app.enter(b.unit_id, 'lab');
  if not (select can_verify from public.members where user_id = auth.uid() and active) then raise exception 'Only an authorised signatory can reopen reports'; end if;
  if b.status not in ('verified','delivered') then raise exception 'This report is not verified'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Enter a reason for the correction'; end if;
  update public.lab_reports set withdrawn_reason = p_reason where booking_id = b.id and withdrawn_reason is null;
  update public.bookings set status = 'entered' where id = b.id;
end $$;

-- ---------- reporting (runs with the caller's own access) ----------
create function public.report(p_kind text, p_unit uuid, p_from date, p_to date) returns json
language plpgsql stable set search_path = '' as $$
declare q text; out json;
  sel constant text := ' and ($1 is null or %s.unit_id = $1) ';
  per constant text := ' and app.day(%s.created_at) between $2 and $3 ';
begin
  if p_kind in ('profit') and app.role() <> 'owner' then raise exception 'Only the owner can see profit'; end if;
  q := case p_kind
  when 'sales' then $q$select app.day(i.created_at) "Date", i.number "Bill no", i.customer_name "Customer", i.customer_phone "Phone", i.gross "Gross", i.discount "Discount",
      i.taxable "Taxable", i.cgst "CGST", i.sgst "SGST", i.total "Total", i.returned "Returned", i.paid "Paid", i.due "Due", i.status "Status"
      from public.invoices i where i.kind='sale' $q$ || format(sel,'i') || format(per,'i') || 'order by i.created_at'
  when 'pathology' then $q$select app.day(i.created_at) "Date", i.number "Bill no", b.number "Booking", i.customer_name "Patient", i.doctor_name "Referred by",
      (select string_agg(description, ', ' order by seq) from public.invoice_items where invoice_id=i.id) "Tests", i.gross "Gross", i.discount "Discount", i.total "Total", i.paid "Paid", i.due "Due", b.status "Status"
      from public.invoices i join public.bookings b on b.invoice_id=i.id where true $q$ || format(sel,'i') || format(per,'i') || 'order by i.created_at'
  when 'daily' then $q$select d "Date", u.name "Unit", sum(bills)::int "Bills", sum(sales) "Sales", sum(ret) "Returns", sum(sales)-sum(ret) "Net sales", sum(cash) "Cash", sum(upi) "UPI", sum(card) "Card" from (
      select i.unit_id, app.day(i.created_at) d, 1 bills, i.total sales, 0 ret, 0 cash, 0 upi, 0 card from public.invoices i where i.status='final'
      union all select r.unit_id, app.day(r.created_at), 0, 0, r.amount, 0, 0, 0 from public.returns r
      union all select y.unit_id, app.day(y.created_at), 0, 0, 0, case when mode='cash' then amount else 0 end, case when mode='upi' then amount else 0 end, case when mode='card' then amount else 0 end from public.payments y) z
      join public.units u on u.id=z.unit_id where d between $2 and $3 $q$ || format(sel,'z') || 'group by d,u.name order by d,u.name'
  when 'customers' then $q$select c.code "ID", c.name "Name", c.phone "Phone", c.age "Age", c.gender "Gender", c.address "Address", count(i.id)::int "Bills", coalesce(sum(i.total-i.returned),0) "Total spent", coalesce(sum(i.due),0) "Due"
      from public.customers c left join public.invoices i on i.customer_id=c.id and i.status='final' $q$ || format(sel,'i') || format(per,'i') || 'group by c.id order by c.code'
  when 'stock' then $q$select m.name "Medicine", m.generic "Generic", b.batch_no "Batch", to_char(b.expiry,'MM/YYYY') "Expiry", b.qty "Units", round(b.qty::numeric/m.pack_size,2) "Packs", b.mrp "MRP", round(b.qty*b.unit_cost,2) "Cost value", round(b.qty*b.mrp/m.pack_size,2) "MRP value", m.rack "Rack"
      from public.batches b join public.medicines m on m.id=b.medicine_id where b.qty>0 $q$ || format(sel,'b') || 'order by m.name,b.expiry'
  when 'low_stock' then $q$select m.name "Medicine", m.manufacturer "Manufacturer", coalesce(sum(b.qty),0)::int "Units", m.reorder_level "Reorder level"
      from public.medicines m left join public.batches b on b.medicine_id=m.id and b.expiry>app.today() where m.active $q$ || format(sel,'m') || 'group by m.id having coalesce(sum(b.qty),0)<=m.reorder_level order by 3,1'
  when 'expiry' then $q$select b.expiry "Expiry", m.name "Medicine", b.batch_no "Batch", b.qty "Units", round(b.qty*b.unit_cost,2) "Cost value", case when b.expiry<=app.today() then 'Expired' else (b.expiry-app.today())||' days' end "Time left"
      from public.batches b join public.medicines m on m.id=b.medicine_id where b.qty>0 and b.expiry<=$3 $q$ || format(sel,'b') || 'order by b.expiry'
  when 'gst' then $q$select t.hsn "HSN", t.gst_rate "GST %", sum(t.taxable) "Taxable", sum(t.gst) "GST", sum(t.amount) "Amount" from (
      select x.unit_id, x.hsn, x.gst_rate, x.taxable, x.gst, x.amount, i.created_at from public.invoice_items x join public.invoices i on i.id=x.invoice_id where i.status='final'
      union all select x.unit_id, x.hsn, x.gst_rate, -(ri.amount-round(ri.amount*x.gst_rate/(100+x.gst_rate),2)), -round(ri.amount*x.gst_rate/(100+x.gst_rate),2), -ri.amount, r.created_at
        from public.return_items ri join public.returns r on r.id=ri.return_id join public.invoice_items x on x.id=ri.item_id) t where true $q$ || format(sel,'t') || format(per,'t') || 'group by 1,2 order by 1,2'
  when 'h1' then $q$select app.day(i.created_at) "Date", i.number "Bill no", i.customer_name "Patient", i.customer_address "Patient address", i.doctor_name "Prescriber", i.doctor_address "Prescriber address", x.description "Medicine", x.schedule "Schedule", x.manufacturer "Manufacturer", x.batch_no "Batch", to_char(x.expiry,'MM/YYYY') "Expiry", x.qty "Quantity", x.returned_qty "Returned"
      from public.invoice_items x join public.invoices i on i.id=x.invoice_id where i.status='final' and x.schedule in ('H1','X') $q$ || format(sel,'i') || format(per,'i') || 'order by i.created_at'
  when 'dues' then $q$select app.day(i.created_at) "Date", i.number "Bill no", i.customer_name "Customer", i.customer_phone "Phone", i.total "Total", i.paid "Paid", i.due "Due" from public.invoices i where i.due>0 $q$ || format(sel,'i') || 'order by i.created_at'
  when 'purchases' then $q$select p.bill_date "Date", s.name "Supplier", p.bill_no "Bill no", p.taxable "Taxable", p.gst "GST", p.total "Total" from public.purchases p join public.suppliers s on s.id=p.supplier_id where p.bill_date between $2 and $3 $q$ || format(sel,'p') || 'order by p.bill_date'
  when 'expenses' then $q$select e.spent_on "Date", u.name "Unit", e.category "Category", e.amount "Amount", e.note "Note" from public.expenses e join public.units u on u.id=e.unit_id where e.spent_on between $2 and $3 $q$ || format(sel,'e') || 'order by e.spent_on'
  when 'profit' then $q$select u.name "Unit", s.v "Net sales", s.g "Less GST", s.c "Cost of goods", w.v "Stock written off", e.v "Expenses", s.v-s.g-s.c-w.v-e.v "Net profit" from public.units u
      cross join lateral (select coalesce(sum(v),0) v, coalesce(sum(g),0) g, coalesce(sum(c),0) c from (
        select i.total v, i.cgst+i.sgst g, (select coalesce(sum(cost),0) from public.invoice_items where invoice_id=i.id) c from public.invoices i where i.unit_id=u.id and i.status='final' and app.day(i.created_at) between $2 and $3
        union all select -r.amount, -r.gst, -r.cost from public.returns r where r.unit_id=u.id and app.day(r.created_at) between $2 and $3) z) s
      cross join lateral (select coalesce(sum(-sign(k.delta)*k.value),0) v from public.stock_moves k where k.unit_id=u.id and k.reason in ('damage','expired','count') and app.day(k.created_at) between $2 and $3) w
      cross join lateral (select coalesce(sum(amount),0) v from public.expenses x where x.unit_id=u.id and x.spent_on between $2 and $3) e
      where $1 is null or u.id=$1 order by u.kind desc$q$
  end;
  if q is null then raise exception 'Unknown report'; end if;
  execute 'select coalesce(json_agg(z), ''[]'') from (' || q || ') z' into out using p_unit, p_from, p_to;
  return out;
end $$;

create function public.dashboard() returns json language sql stable set search_path = '' as $$
with t as (select app.today() d, date_trunc('month', app.today())::date m),
net as (select unit_id, app.day(created_at) d, total v from public.invoices where status='final' and created_at >= now() - interval '40 days'
        union all select unit_id, app.day(created_at), -amount from public.returns where created_at >= now() - interval '40 days'),
low as (select m.id, m.name, coalesce(sum(b.qty),0)::int qty, m.reorder_level from public.medicines m left join public.batches b on b.medicine_id=m.id and b.expiry>app.today()
        where m.active group by m.id having coalesce(sum(b.qty),0) <= m.reorder_level),
ex as (select m.id, m.name, b.batch_no, b.expiry, b.qty from public.batches b join public.medicines m on m.id=b.medicine_id where b.qty>0 and b.expiry <= app.today()+90)
select json_build_object(
  'units', (select json_agg(json_build_object('id',u.id,'kind',u.kind,'name',u.name,
      'today',(select coalesce(sum(v),0) from net,t where net.unit_id=u.id and net.d=t.d),
      'month',(select coalesce(sum(v),0) from net,t where net.unit_id=u.id and net.d>=t.m)) order by u.kind desc) from public.units u where u.id in (select app.my_units())),
  'days', (select json_agg(json_build_object('d',g::date,
      'store',(select coalesce(sum(v),0) from net join public.units u on u.id=net.unit_id where u.kind='store' and net.d=g::date),
      'lab',(select coalesce(sum(v),0) from net join public.units u on u.id=net.unit_id where u.kind='lab' and net.d=g::date)) order by g) from t, generate_series(t.d-13, t.d, interval '1 day') g),
  'customers', (select count(*) from public.customers),
  'bookings_today', (select count(*) from public.bookings,t where app.day(created_at)=t.d and status<>'cancelled'),
  'to_verify', (select count(*) from public.bookings where status='entered'),
  'due', (select coalesce(sum(due),0) from public.invoices where due>0), 'due_count', (select count(*) from public.invoices where due>0),
  'low_count', (select count(*) from low), 'low', (select coalesce(json_agg(x),'[]') from (select * from low order by qty, name limit 6) x),
  'expiry_count', (select count(*) from ex), 'expiry', (select coalesce(json_agg(x),'[]') from (select * from ex order by expiry limit 6) x))
$$;

create function public.close_month(p_unit uuid, p_month date) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.units; m date := date_trunc('month', p_month)::date; e date := (m + interval '1 month - 1 day')::date;
begin
  u := app.enter(p_unit, null);
  if app.role() <> 'owner' then raise exception 'Only the owner can close a month'; end if;
  if e >= app.today() then raise exception 'A month can be closed only after it ends'; end if;
  insert into public.closings (org_id, unit_id, month, totals) values (u.org_id, u.id, m, (public.report('profit', u.id, m, e)->0)::jsonb);
exception when unique_violation then raise exception 'This month is already closed';
end $$;

create function app.backup(p_org uuid) returns json language plpgsql stable security definer set search_path = '' as $$
declare t text; part json; res jsonb := '{}';
begin
  foreach t in array array['units','members','customers','doctors','suppliers','medicines','batches','stock_moves','purchases','invoices','payments','returns',
    'expenses','tests','bookings','lab_reports','messages','closings'] loop
    execute format('select coalesce(json_agg(x), ''[]'') from public.%I x where org_id = $1', t) into part using p_org;
    res := res || jsonb_build_object(t, part);
  end loop;
  foreach t in array array['purchase_items','invoice_items','return_items','test_params','results'] loop
    execute format('select coalesce(json_agg(x), ''[]'') from public.%I x where unit_id in (select id from public.units where org_id = $1)', t) into part using p_org;
    res := res || jsonb_build_object(t, part);
  end loop;
  return res;
end $$;
create function public.backup_data() returns json language plpgsql stable security definer set search_path = '' as $$
begin
  if app.role() is distinct from 'owner' then raise exception 'Only the owner can download a backup'; end if;
  return app.backup(app.org());
end $$;
create function public.backup_org(p_org uuid) returns json language sql stable security definer set search_path = '' as $$ select app.backup(p_org) $$;

create function public.log_message(p_kind text, p_ref uuid, p_channel text) returns json
language plpgsql security definer set search_path = '' as $$
declare un uuid; cu uuid; ph text; mid uuid; u public.units; cons boolean;
begin
  if p_kind = 'report' then
    select b.unit_id, b.customer_id, c.phone into un, cu, ph from public.bookings b join public.customers c on c.id = b.customer_id
    where b.id = p_ref and b.status in ('verified','delivered');
    if un is null then raise exception 'Only a verified report can be shared'; end if;
  else
    select unit_id, customer_id, customer_phone into un, cu, ph from public.invoices where id = p_ref and status = 'final';
  end if;
  u := app.enter(un, null);
  select c.phone, c.wa_consent into ph, cons from public.customers c where c.id = cu;
  if ph is null then raise exception 'Add the customer''s phone number first'; end if;
  if not cons then raise exception 'The customer has not agreed to WhatsApp messages. Record their consent on the customer page first.'; end if;
  insert into public.messages (org_id, unit_id, customer_id, phone, kind, ref_id, channel, status)
  values (u.org_id, u.id, cu, ph, p_kind, p_ref, p_channel, case p_channel when 'api' then 'queued' else 'opened' end) returning id into mid;
  if p_kind = 'report' then update public.bookings set status = 'delivered' where id = p_ref and status = 'verified'; end if;
  return json_build_object('id', mid, 'phone', ph, 'unit_id', u.id, 'org_id', u.org_id, 'wa_phone_id', u.wa_phone_id, 'unit', u.name);
end $$;

revoke execute on all functions in schema public from public, anon;
revoke execute on function app.enter(uuid, text), app.take_payments(uuid, jsonb), app.next_no(uuid, text, text), app.backup(uuid) from public, authenticated;
grant execute on function public.create_sale(jsonb), public.add_payment(uuid, numeric, text, text), public.return_sale(uuid, jsonb, text, boolean, text),
  public.cancel_invoice(uuid, text, text), public.create_purchase(jsonb), public.adjust_stock(uuid, int, text, text), public.save_test(jsonb),
  public.create_booking(jsonb), public.advance_sample(uuid, text), public.save_results(uuid, jsonb), public.verify_report(uuid),
  public.reopen_report(uuid, text), public.report(text, uuid, date, date), public.dashboard(), public.close_month(uuid, date),
  public.backup_data(), public.log_message(text, uuid, text) to authenticated;
grant execute on function public.backup_org(uuid) to service_role;
revoke execute on function public.backup_org(uuid) from authenticated;

insert into storage.buckets (id, name, public) values ('backups', 'backups', false) on conflict do nothing;
