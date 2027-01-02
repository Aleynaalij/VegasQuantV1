import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const ids = Array.from(
  { length: 10 },
  (_, n) => `00000000-0000-4000-8000-${String(n + 1).padStart(12, "0")}`,
);

test("new $9.99 checkout and both renewal cohorts survive a gated cutover", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role service_role; create role authenticated; create role anon;
      create schema private; create schema auth;
      create table auth.users (id uuid primary key, email_confirmed_at timestamptz);
      create table private.memberships (
        user_id uuid not null, starts_at timestamptz not null, expires_at timestamptz not null, revoked_at timestamptz, season text, plan text, order_id uuid
      );
      create table private.billing_orders (
        id uuid primary key,user_id uuid not null,plan text not null
        check(plan in ('full','half','monthly')),amount integer not null
        check(amount in (500,700,1000,2000)),expires_at timestamptz not null,
        state text not null default 'pending',created_at timestamptz not null default now(),checkout_id text unique,payment_intent text unique
      );
      create table private.billing_subscriptions (
        id text primary key,user_id uuid not null,order_id uuid not null unique,
        customer_id text not null,status text not null,cancel_at_period_end boolean not null,
        paid_until timestamptz,updated_at timestamptz not null default now()
      );
      create table private.billing_invoices (
        id text primary key,subscription_id text not null,payment_intent text unique,period_end timestamptz not null,revoked_at timestamptz
      );
      create table private.billing_events(event_id text primary key,event_type text,order_id uuid);
      create table private.account_erasure_jobs(user_id uuid primary key,expires_at timestamptz);
      create function private.billing_link(p_order uuid,p_checkout text) returns void language sql security definer set search_path='' as $$update private.billing_orders set checkout_id=p_checkout where id=p_order$$;
      create function private.billing_order(p_id uuid,p_user uuid,p_plan text,p_expires timestamptz)
      returns jsonb language sql security definer set search_path='' as $$select '{}'::jsonb$$;
      create function public.billing_order(p_id uuid,p_user uuid,p_plan text,p_expires timestamptz)
      returns jsonb language sql set search_path='' as $$select private.billing_order(p_id,p_user,p_plan,p_expires)$$;
      grant usage on schema private to service_role;
      revoke all on function private.billing_order(uuid,uuid,text,timestamptz),
        public.billing_order(uuid,uuid,text,timestamptz) from public,anon,authenticated;
      grant execute on function private.billing_order(uuid,uuid,text,timestamptz),
        public.billing_order(uuid,uuid,text,timestamptz) to service_role;
    `);
    await db.exec(
      await fs.readFile(
        "supabase/migrations/20261213113000_premium_price_catalog.sql",
        "utf8",
      ),
    );
    for (const user of ids.slice(0, 5))
      await db.query("insert into auth.users values($1,now())", [user]);
    await db.query("insert into auth.users values($1,null)", [ids[5]]);
    // Preserve a previously purchased season pass and its dated access.
    await db.query(
      "insert into private.billing_orders(id,user_id,plan,amount,expires_at,state) values($1,$2,'full',2000,now()+interval '7 days','paid')",
      [ids[7], ids[3]],
    );
    await db.query(
      "insert into private.memberships values($1, now()-interval '1 day',now()+interval '7 days',null)",
      [ids[3]],
    );
    async function role(
      name: "service_role" | "anon" | "authenticated",
      action: () => Promise<unknown>,
    ) {
      await db.exec(`set role ${name}`);
      try {
        return await action();
      } finally {
        await db.exec("reset role");
      }
    }
    async function catalog() {
      return (
        await db.query<{ offers: { plan: string; amount: number }[] }>(
          "select public.billing_catalog_v2() as offers",
        )
      ).rows[0].offers;
    }
    const legacy = (user: string, order: string) =>
      db.query<{ snapshot: { amount: number; checkout_session_expires_at: number | null } }>(
        "select public.billing_order($1,$2,'monthly',now()+interval '32 days') as snapshot",
        [order, user],
      );
    const buy = (
      user: string,
      order: string,
      amount: number,
      plan = "monthly",
    ) =>
      db.query<{ snapshot: { amount: number; id: string; created_at: string; checkout_session_expires_at: number | null } }>(
        "select public.billing_order_v2($1,$2,$3,now()+interval '32 days',$4) as snapshot",
        [order, user, plan, amount],
      );
    await assert.rejects(role("anon", catalog), /permission denied/);
    await assert.rejects(
      role("authenticated", () => buy(ids[0], ids[6], 500)),
      /permission denied/,
    );
    await assert.rejects(
      role("service_role", () =>
        db.exec(
          "update private.billing_catalog_policy set premium_999_active=true",
        ),
      ),
      /permission denied/,
    );
    const staged = (await role("service_role", catalog)) as Awaited<
      ReturnType<typeof catalog>
    >;
    assert.equal(staged.find((x) => x.plan === "monthly")?.amount, 500);
    const before = (await role("service_role", () =>
      legacy(ids[0], ids[6]),
    )) as Awaited<ReturnType<typeof legacy>>;
    assert.equal(before.rows[0].snapshot.amount, 500);
    assert.equal(before.rows[0].snapshot.checkout_session_expires_at,null);
    await assert.rejects(
      role("service_role", () => buy(ids[1], ids[8], 999)),
      /Pricing changed/,
    );

    await db.exec(
      "update private.billing_catalog_policy set premium_999_active=true where singleton",
    );
    const activated = (await role("service_role", catalog)) as Awaited<
      ReturnType<typeof catalog>
    >;
    assert.deepEqual(activated, [
      { plan: "monthly", amount: 999, recurring: true, expires_at: null },
    ]);
    await assert.rejects(
      role("service_role", () => legacy(ids[1], ids[8])),
      /Pricing changed/,
    );
    await assert.rejects(
      role("service_role", () => buy(ids[1], ids[8], 500)),
      /Pricing changed/,
    );
    await assert.rejects(
      role("service_role", () => buy(ids[1], ids[8], 2000, "full")),
      /Pricing changed/,
    );
    await assert.rejects(
      role("service_role", () => buy(ids[3], ids[9], 999)),
      /Access or subscription/,
    );
    await assert.rejects(
      role("service_role", () => buy(ids[5], ids[9], 999)),
      /Confirmed account/,
    );
    await assert.rejects(
      role("service_role", () => buy(ids[0], ids[9], 999)),
      /Another checkout is pending/,
    );
    const after = (await role("service_role", () =>
      buy(ids[1], ids[8], 999),
    )) as Awaited<ReturnType<typeof buy>>;
    assert.equal(after.rows[0].snapshot.amount, 999);
    assert.equal(after.rows[0].snapshot.checkout_session_expires_at,Math.floor(Date.parse(after.rows[0].snapshot.created_at)/1000)+1860);
    const again = (await role("service_role", () =>
      buy(ids[1], ids[9], 999),
    )) as Awaited<ReturnType<typeof buy>>;
    assert.equal(again.rows[0].snapshot.id, ids[8]);
    assert.equal(again.rows[0].snapshot.checkout_session_expires_at,after.rows[0].snapshot.checkout_session_expires_at);

    const originalAmount = async (id: string) =>
      (
        await db.query(
          "select public.billing_monthly_order_amount($1) as amount",
          [id],
        )
      ).rows[0];
    await assert.rejects(
      role("anon", () => originalAmount(ids[8])),
      /permission denied/,
    );
    await assert.rejects(
      role("authenticated", () => originalAmount(ids[8])),
      /permission denied/,
    );
    assert.deepEqual(await role("service_role", () => originalAmount(ids[6])), {
      amount: 500,
    });
    assert.deepEqual(await role("service_role", () => originalAmount(ids[8])), {
      amount: 999,
    });
    assert.deepEqual(await role("service_role", () => originalAmount(ids[7])), {
      amount: null,
    });
    assert.deepEqual(await role("service_role", () => originalAmount(ids[9])), {
      amount: null,
    });

    const sync = (order: string, person: string, amount: number, n: number) =>
      db.query("select private.billing_subscription_sync($1::jsonb)", [
        JSON.stringify({
          id: `sub_${person}`,
          order_id: order,
          customer_id: `cus_${person}`,
          status: "active",
          cancel_at_period_end: false,
          invoice_id: `inv_${person}_${n}`,
          amount_paid: amount,
          payment_intent: `pi_${person}_${n}`,
          period_end: new Date(Date.now() + n * 86400000).toISOString(),
          event_id: `evt_${person}_${n}`,
          event_type: "invoice.paid",
        }),
      ]);
    await assert.rejects(
      role("authenticated", () => sync(ids[6], "legacy", 500, 31)),
      /permission denied/,
    );
    await assert.rejects(
      role("service_role", () =>
        db.query(
          "select private.billing_order_with_quote(null,null,null,null,null,false)",
        ),
      ),
      /permission denied/,
    );
    await assert.rejects(sync(ids[6], "legacy", 999, 31), /Invoice mismatch/);
    await assert.rejects(sync(ids[8], "new", 500, 31), /Invoice mismatch/);
    await sync(ids[6], "legacy", 500, 31);
    await sync(ids[8], "new", 999, 31);
    await sync(ids[8], "new", 999, 31); // Duplicate event does not duplicate access.
    await db.exec(
      "update private.billing_catalog_policy set sales_paused=true where singleton",
    );
    assert.deepEqual(await role("service_role", catalog), []);
    await assert.rejects(
      role("service_role", () => buy(ids[4], ids[9], 999)),
      /Pricing changed/,
    );
    await assert.rejects(
      role("service_role", () => legacy(ids[4], ids[9])),
      /Pricing changed/,
    );
    await sync(ids[6], "legacy", 500, 61);
    await sync(ids[8], "new", 999, 61);
    assert.deepEqual(
      (
        await db.query(
          "select plan,amount,state from private.billing_orders order by amount",
        )
      ).rows,
      [
        { plan: "monthly", amount: 500, state: "paid" },
        { plan: "monthly", amount: 999, state: "paid" },
        { plan: "full", amount: 2000, state: "paid" },
      ],
    );
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int as n from private.billing_invoices",
        )
      ).rows[0].n,
      4,
    );
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int as n from private.memberships",
        )
      ).rows[0].n,
      1,
    );
  } finally {
    await db.close();
  }
});
