-- Install before the app release. New pricing is OFF until a separately approved activation.
create table private.billing_catalog_policy (
  singleton boolean primary key default true check(singleton),
  premium_999_active boolean not null default false,
  sales_paused boolean not null default false
);
alter table private.billing_catalog_policy enable row level security;
revoke all on private.billing_catalog_policy from public, anon, authenticated, service_role;
insert into private.billing_catalog_policy(singleton) values (true);

-- The legacy set remains valid for historical orders and their renewals.
alter table private.billing_orders drop constraint billing_orders_amount_check;
alter table private.billing_orders add constraint billing_orders_amount_check
  check (amount in (500,700,1000,2000) or (amount=999 and plan='monthly'));

-- Only newly created v2 orders record a Stripe session expiry. Keep every
-- pre-existing/legacy row NULL so its original order-created +30m provider
-- idempotency parameters are unchanged. This is not the entitlement expires_at.
alter table private.billing_orders add column checkout_session_expires_at bigint;
alter table private.billing_orders add constraint billing_orders_checkout_session_expiry_check
  check (checkout_session_expires_at is null or
    checkout_session_expires_at=floor(extract(epoch from created_at))::bigint+31*60);

-- A v2 provider create is durably claimed before any external request.
-- A terminal expired provider session has a separate marker; it is not a
-- revoked payment or an entitlement. Existing orders are not backfilled.
alter table private.billing_orders add column checkout_attempted_at timestamptz;
alter table private.billing_orders add column checkout_reconciled_expired_at timestamptz;
alter table private.billing_orders add constraint billing_orders_reconciled_expired_check
  check (checkout_reconciled_expired_at is null or
    (state='pending' and checkout_id is not null and payment_intent is null));

-- One schedule used for both the display and the order under a shared policy lock.
create function private.billing_catalog_prices(p_new boolean)
returns table(plan text, amount integer, recurring boolean, expires_at timestamptz)
language sql stable set search_path='' as $$
  select 'monthly'::text, case when p_new then 999 else 500 end, true, null::timestamptz
  where p_new is not null
  union all
  select 'full'::text, 2000, false, '2027-02-16T12:00:00Z'::timestamptz
  where not p_new and now() < '2027-02-16T12:00:00Z'::timestamptz
$$;

create function private.billing_catalog_v2() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(q) order by q.plan), '[]'::jsonb)
    from private.billing_catalog_policy p
    cross join lateral private.billing_catalog_prices(p.premium_999_active) q
   where p.singleton and not p.sales_paused
$$;
create function public.billing_catalog_v2() returns jsonb
language sql stable security invoker set search_path='' as $$
  select private.billing_catalog_v2()
$$;

create function private.billing_order_with_quote(
  p_id uuid,p_user uuid,p_plan text,p_expires timestamptz,
  p_expected_amount integer,p_legacy boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  o private.billing_orders;
  q record;
  new_prices boolean;
  paused boolean;
begin
  perform pg_advisory_xact_lock(hashtext(p_user::text));
  select premium_999_active,sales_paused into new_prices,paused
    from private.billing_catalog_policy where singleton for share;
  if not found or paused or (p_legacy and new_prices) then
    raise exception 'Pricing changed';
  end if;
  if not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null) then
    raise exception 'Confirmed account required';
  end if;
  select * into q from private.billing_catalog_prices(new_prices) where plan=p_plan;
  if not found or p_expected_amount is distinct from q.amount then
    raise exception 'Pricing changed';
  end if;
  if p_expires is null or p_expires<=now() then raise exception 'Invalid plan'; end if;
  if p_plan='full' and p_expires is distinct from q.expires_at then raise exception 'Invalid season'; end if;
  if exists(select 1 from private.memberships where user_id=p_user and revoked_at is null and starts_at<=now() and expires_at>now())
  or exists(select 1 from private.billing_subscriptions where user_id=p_user and (paid_until>now() or status not in ('canceled','incomplete_expired'))) then
    raise exception 'Access or subscription already exists';
  end if;
  -- Reconcile older unresolved attempts BEFORE allocating or returning any
  -- newer checkout. A legacy NULL-expiry order has unknown attempt history.
  -- A new v2 unlinked order with no claim cannot have called Stripe: legacy
  -- callers are barred from v2 rows and the v2 route requires a locked claim.
  select * into o from private.billing_orders where user_id=p_user and state='pending'
    and checkout_reconciled_expired_at is null
    and created_at<=now()-interval '31 minutes'
    and (checkout_id is not null or checkout_attempted_at is not null or checkout_session_expires_at is null)
    order by created_at,id limit 1;
  if found then
    if p_legacy then raise exception 'Another checkout is pending reconciliation'; end if;
    return to_jsonb(o)||jsonb_build_object('requires_checkout_reconciliation',true);
  end if;
  select * into o from private.billing_orders where user_id=p_user and state='pending'
    and checkout_reconciled_expired_at is null
    and created_at>now()-interval '31 minutes' order by created_at desc limit 1;
  if found then
    if o.plan<>p_plan or o.amount<>q.amount or (p_legacy and o.checkout_session_expires_at is not null) then
      raise exception 'Another checkout is pending';
    end if;
    return to_jsonb(o);
  end if;
  insert into private.billing_orders(id,user_id,plan,amount,expires_at,checkout_session_expires_at)
  values(p_id,p_user,p_plan,q.amount,p_expires,
    case when p_legacy then null else floor(extract(epoch from now()))::bigint+31*60 end)
  returning * into o;
  return to_jsonb(o);
end
$$;

-- Old web releases can keep serving the old offers until activation. After activation
-- they must not create a checkout at any price because their view didn't quote $9.99.
create or replace function private.billing_order(p_id uuid,p_user uuid,p_plan text,p_expires timestamptz)
returns jsonb language sql security definer set search_path='' as $$
  select private.billing_order_with_quote(p_id,p_user,p_plan,p_expires,
    case when p_plan='full' then 2000 when p_plan='monthly' then 500 end,true)
$$;

create function private.billing_order_v2(
  p_id uuid,p_user uuid,p_plan text,p_expires timestamptz,p_expected_amount integer
) returns jsonb language sql security definer set search_path='' as $$
  select private.billing_order_with_quote(p_id,p_user,p_plan,p_expires,p_expected_amount,false)
$$;
create function public.billing_order_v2(
  p_id uuid,p_user uuid,p_plan text,p_expires timestamptz,p_expected_amount integer
) returns jsonb language sql security invoker set search_path='' as $$
  select private.billing_order_v2(p_id,p_user,p_plan,p_expires,p_expected_amount)
$$;

revoke all on function private.billing_catalog_prices(boolean),
  private.billing_order_with_quote(uuid,uuid,text,timestamptz,integer,boolean)
  from public,anon,authenticated,service_role;
revoke all on function private.billing_catalog_v2(),public.billing_catalog_v2(),
  private.billing_order_v2(uuid,uuid,text,timestamptz,integer),
  public.billing_order_v2(uuid,uuid,text,timestamptz,integer)
  from public,anon,authenticated;
grant execute on function private.billing_catalog_v2(),public.billing_catalog_v2(),
  private.billing_order_v2(uuid,uuid,text,timestamptz,integer),
  public.billing_order_v2(uuid,uuid,text,timestamptz,integer)
  to service_role;

-- Service-only exact checkout transitions. User advisory lock serializes
-- order allocation, provider claim/link/release, and webhook fulfillment.
-- Lock auth user after advisory lock to preserve the existing erasure lease.
create function private.billing_checkout_claim_v2(p_order uuid,p_user uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare o private.billing_orders; begin
 perform pg_advisory_xact_lock(hashtext(p_user::text));
 perform 1 from private.billing_catalog_policy where singleton and not sales_paused for share;
 if not found then return false; end if;
 perform 1 from auth.users where id=p_user and email_confirmed_at is not null for update;
 if not found or exists(select 1 from private.account_erasure_jobs where user_id=p_user and expires_at>clock_timestamp()) then
   return false;
 end if;
 select * into o from private.billing_orders where id=p_order and user_id=p_user for update;
 if not found or o.state<>'pending' or o.checkout_id is not null or o.checkout_reconciled_expired_at is not null
   or o.created_at<=clock_timestamp()-interval '31 minutes'
   or to_timestamp(coalesce(o.checkout_session_expires_at,floor(extract(epoch from o.created_at))::bigint+1800))<=clock_timestamp()
   then return false; end if;
 if exists(select 1 from private.memberships where user_id=p_user and revoked_at is null and starts_at<=now() and expires_at>now())
 or exists(select 1 from private.billing_subscriptions where user_id=p_user and (paid_until>now() or status not in ('canceled','incomplete_expired')))
 or exists(select 1 from private.billing_orders where user_id=p_user and id<>p_order and state='pending'
      and checkout_reconciled_expired_at is null and created_at<=clock_timestamp()-interval '31 minutes'
      and (checkout_id is not null or checkout_attempted_at is not null or checkout_session_expires_at is null)) then
   return false;
 end if;
 update private.billing_orders set checkout_attempted_at=coalesce(checkout_attempted_at,clock_timestamp()) where id=p_order;
 return true;
end $$;
create function public.billing_checkout_claim_v2(p_order uuid,p_user uuid)
returns boolean language sql security invoker set search_path='' as $$
 select private.billing_checkout_claim_v2(p_order,p_user)
$$;

create function private.billing_checkout_link_v2(p_order uuid,p_user uuid,p_checkout text)
returns boolean language plpgsql security definer set search_path='' as $$
declare o private.billing_orders; begin
 perform pg_advisory_xact_lock(hashtext(p_user::text));
 perform 1 from auth.users where id=p_user and email_confirmed_at is not null for update;
 if not found or exists(select 1 from private.account_erasure_jobs where user_id=p_user and expires_at>clock_timestamp()) then
   return false;
 end if;
 select * into o from private.billing_orders where id=p_order and user_id=p_user for update;
 if not found or o.state<>'pending' or o.checkout_attempted_at is null or o.checkout_reconciled_expired_at is not null
   or o.created_at<=clock_timestamp()-interval '31 minutes'
   or to_timestamp(coalesce(o.checkout_session_expires_at,floor(extract(epoch from o.created_at))::bigint+1800))<=clock_timestamp()
   or p_checkout is null or p_checkout !~ '^cs_(live|test)_[a-zA-Z0-9_]+$'
   or (o.checkout_id is not null and o.checkout_id<>p_checkout) then return false; end if;
 if exists(select 1 from private.memberships where user_id=p_user and revoked_at is null and starts_at<=now() and expires_at>now())
 or exists(select 1 from private.billing_subscriptions where user_id=p_user and (paid_until>now() or status not in ('canceled','incomplete_expired'))) then return false; end if;
 update private.billing_orders set checkout_id=p_checkout where id=p_order;
 return true;
end $$;
create function public.billing_checkout_link_v2(p_order uuid,p_user uuid,p_checkout text)
returns boolean language sql security invoker set search_path='' as $$
 select private.billing_checkout_link_v2(p_order,p_user,p_checkout)
$$;

-- Old web releases retain their original link parameters only on legacy rows,
-- but no longer silently succeed on a missing, changed or reconciled order.
create or replace function private.billing_link(p_order uuid,p_checkout text)
returns void language plpgsql security definer set search_path='' as $$
declare owner uuid; o private.billing_orders;begin
 select user_id into owner from private.billing_orders where id=p_order;
 if not found then raise exception 'Order unavailable'; end if;
 perform pg_advisory_xact_lock(hashtext(owner::text));
 perform 1 from auth.users where id=owner and email_confirmed_at is not null for update;
 if not found or exists(select 1 from private.account_erasure_jobs where user_id=owner and expires_at>clock_timestamp()) then
   raise exception 'Order unavailable';
 end if;
 select * into o from private.billing_orders where id=p_order and user_id=owner for update;
 if not found or o.state<>'pending' or o.checkout_session_expires_at is not null or o.checkout_reconciled_expired_at is not null
   or o.created_at<=clock_timestamp()-interval '31 minutes'
   or p_checkout is null or p_checkout !~ '^cs_(live|test)_[a-zA-Z0-9_]+$'
   or (o.checkout_id is not null and o.checkout_id<>p_checkout) then raise exception 'Checkout link mismatch'; end if;
 update private.billing_orders set checkout_id=p_checkout where id=p_order;
end $$;

-- Called only by the trusted service route after retrieving an exact terminal
-- expired, unpaid Stripe session with no payment intent/subscription. NULL
-- expected link permits recovering a positive exact provider receipt from a
-- lost link; an absent result or partial list is NOT proof and never calls this.
create function private.billing_checkout_release_expired_v2(
 p_order uuid,p_user uuid,p_expected_checkout text,p_verified_checkout text)
returns boolean language plpgsql security definer set search_path='' as $$
declare o private.billing_orders; begin
 perform pg_advisory_xact_lock(hashtext(p_user::text));
 perform 1 from auth.users where id=p_user and email_confirmed_at is not null for update;
 if not found or exists(select 1 from private.account_erasure_jobs where user_id=p_user and expires_at>clock_timestamp()) then
   return false;
 end if;
 select * into o from private.billing_orders where id=p_order and user_id=p_user for update;
 if not found or o.state<>'pending' or o.checkout_reconciled_expired_at is not null
   or o.created_at>clock_timestamp()-interval '31 minutes'
   or o.checkout_id is distinct from p_expected_checkout
   or p_verified_checkout is null or p_verified_checkout !~ '^cs_(live|test)_[a-zA-Z0-9_]+$'
   or (p_expected_checkout is not null and p_expected_checkout<>p_verified_checkout)
   or o.payment_intent is not null
   or exists(select 1 from private.billing_subscriptions where order_id=p_order)
   or exists(select 1 from private.memberships where order_id=p_order) then return false; end if;
 update private.billing_orders set checkout_id=p_verified_checkout,
   checkout_reconciled_expired_at=clock_timestamp() where id=p_order;
 return true;
end $$;
create function public.billing_checkout_release_expired_v2(
 p_order uuid,p_user uuid,p_expected_checkout text,p_verified_checkout text)
returns boolean language sql security invoker set search_path='' as $$
 select private.billing_checkout_release_expired_v2(p_order,p_user,p_expected_checkout,p_verified_checkout)
$$;

revoke all on function private.billing_checkout_claim_v2(uuid,uuid),public.billing_checkout_claim_v2(uuid,uuid),
 private.billing_checkout_link_v2(uuid,uuid,text),public.billing_checkout_link_v2(uuid,uuid,text),
 private.billing_checkout_release_expired_v2(uuid,uuid,text,text),public.billing_checkout_release_expired_v2(uuid,uuid,text,text)
 from public,anon,authenticated;
grant execute on function private.billing_checkout_claim_v2(uuid,uuid),public.billing_checkout_claim_v2(uuid,uuid),
 private.billing_checkout_link_v2(uuid,uuid,text),public.billing_checkout_link_v2(uuid,uuid,text),
 private.billing_checkout_release_expired_v2(uuid,uuid,text,text),public.billing_checkout_release_expired_v2(uuid,uuid,text,text)
 to service_role;
revoke all on function private.billing_link(uuid,text) from public,anon,authenticated;
grant execute on function private.billing_link(uuid,text) to service_role;

-- Preserve historical one-time fulfillment while taking the same user lock as
-- allocation. A reconciled terminal expiry must never become paid afterwards.
create or replace function private.billing_fulfill(p_order uuid,p_checkout text,p_intent text,p_amount integer,p_event text,p_type text)
returns void language plpgsql security definer set search_path='' as $$
declare o private.billing_orders; owner uuid; begin
 select user_id into owner from private.billing_orders where id=p_order;
 if not found then raise exception 'Order mismatch'; end if;
 perform pg_advisory_xact_lock(hashtext(owner::text));
 select * into o from private.billing_orders where id=p_order and user_id=owner for update;
 if not found or o.amount<>p_amount or (o.checkout_id is not null and o.checkout_id<>p_checkout)
   or o.checkout_reconciled_expired_at is not null then raise exception 'Order mismatch'; end if;
 if exists(select 1 from private.billing_events where event_id=p_event) then return; end if;
 if o.state='revoked' then return; end if;
 update private.billing_orders set state='paid',checkout_id=p_checkout,payment_intent=p_intent where id=o.id;
 if o.expires_at>now() then
 insert into private.memberships(user_id,season,plan,expires_at,order_id) values(o.user_id,'2026',o.plan,o.expires_at,o.id) on conflict(order_id) do nothing;
 end if;
 insert into private.billing_events(event_id,event_type,order_id) values(p_event,p_type,o.id) on conflict do nothing;
end $$;
revoke all on function private.billing_fulfill(uuid,text,text,integer,text,text) from public,anon,authenticated;
grant execute on function private.billing_fulfill(uuid,text,text,integer,text,text) to service_role;

-- Webhook service reads only the immutable amount, not customer or order metadata.
-- No matching monthly order includes the account-erasure case.
create function private.billing_monthly_order_amount(p_order uuid)
returns integer language sql stable security definer set search_path='' as $$
  select amount from private.billing_orders where id=p_order and plan='monthly'
$$;
create function public.billing_monthly_order_amount(p_order uuid)
returns integer language sql stable security invoker set search_path='' as $$
  select private.billing_monthly_order_amount(p_order)
$$;
revoke all on function private.billing_monthly_order_amount(uuid),
  public.billing_monthly_order_amount(uuid) from public,anon,authenticated;
grant execute on function private.billing_monthly_order_amount(uuid),
  public.billing_monthly_order_amount(uuid) to service_role;

-- Renewal validation binds to the original order, never to the current offer.
CREATE OR REPLACE FUNCTION private.billing_subscription_sync(p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o private.billing_orders; s private.billing_subscriptions; owner uuid; begin
 select user_id into owner from private.billing_orders where id=(p->>'order_id')::uuid;
 if not found then raise exception 'Invalid subscription order'; end if;
 perform pg_advisory_xact_lock(hashtext(owner::text));
 select * into o from private.billing_orders where id=(p->>'order_id')::uuid and user_id=owner for update;
 if not found or o.plan<>'monthly' or o.amount not in (500,999) or o.checkout_reconciled_expired_at is not null then raise exception 'Invalid subscription order'; end if;
 select * into s from private.billing_subscriptions where id=p->>'id' for update;
 if found and (s.order_id<>o.id or s.customer_id<>p->>'customer_id') then raise exception 'Subscription mismatch'; end if;
 insert into private.billing_subscriptions(id,user_id,order_id,customer_id,status,cancel_at_period_end)
 values(p->>'id',o.user_id,o.id,p->>'customer_id',p->>'status',(p->>'cancel_at_period_end')::boolean)
 on conflict(id) do update set status=excluded.status,cancel_at_period_end=excluded.cancel_at_period_end,updated_at=now();
 if nullif(p->>'invoice_id','') is not null then
  if (p->>'amount_paid')::integer is distinct from o.amount or (p->>'period_end')::timestamptz<=now()-interval '1 year' then raise exception 'Invoice mismatch'; end if;
  insert into private.billing_invoices(id,subscription_id,payment_intent,period_end)
   values(p->>'invoice_id',p->>'id',p->>'payment_intent',(p->>'period_end')::timestamptz) on conflict(id) do nothing;
  update private.billing_subscriptions set paid_until=(select max(period_end) from private.billing_invoices where subscription_id=p->>'id' and revoked_at is null) where id=p->>'id';
  update private.billing_orders set state='paid' where id=o.id and state<>'revoked';
 end if;
 insert into private.billing_events(event_id,event_type,order_id) values(p->>'event_id',p->>'event_type',o.id) on conflict do nothing;
end $function$;
revoke all on function private.billing_subscription_sync(jsonb) from public,anon,authenticated;
grant execute on function private.billing_subscription_sync(jsonb) to service_role;
