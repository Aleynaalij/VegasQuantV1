import assert from "node:assert/strict";
import test from "node:test";
import type Stripe from "stripe";
import {
  syncSubscription,
  type SubscriptionSyncDb,
} from "../src/lib/subscription-sync";

function fixture(
  original: number | null,
  item: number,
  paid: number,
  options: { status?: string; customer?: string; refunded?: boolean } = {},
) {
  const calls: [string, Record<string, unknown>][] = [];
  const db = {
    async rpc(name: string, args: Record<string, unknown>) {
      calls.push([name, args]);
      return {
        data: name === "billing_monthly_order_amount" ? original : null,
        error: null,
      };
    },
  } as unknown as SubscriptionSyncDb;
  let invoiceReads = 0;
  let intentReads = 0;
  const stripe = {
    subscriptions: {
      async retrieve() {
        return {
          id: "sub_one",
          customer: "cus_one",
          status: options.status ?? "active",
          cancel_at_period_end: false,
          metadata: { order_id: "order_one" },
          latest_invoice: "in_one",
          items: {
            data: [
              {
                id: "si_one",
                quantity: 1,
                price: {
                  unit_amount: item,
                  currency: "usd",
                  recurring: { interval: "month", interval_count: 1 },
                },
              },
            ],
          },
        };
      },
    },
    invoices: {
      async retrieve() {
        invoiceReads++;
        return {
          id: "in_one",
          status: "paid",
          amount_paid: paid,
          currency: "usd",
          customer: options.customer ?? "cus_one",
          parent: { subscription_details: { subscription: "sub_one" } },
          lines: {
            data: [
              {
                period: { end: 1800000000 },
                parent: {
                  subscription_item_details: { subscription_item: "si_one" },
                },
              },
            ],
          },
          payments: {
            data: [
              {
                status: "paid",
                payment: { type: "payment_intent", payment_intent: "pi_one" },
              },
            ],
          },
        };
      },
    },
    paymentIntents: {
      async retrieve() {
        intentReads++;
        return {
          status: "succeeded",
          latest_charge: {
            refunded: options.refunded ?? false,
            amount_refunded: 0,
            disputed: false,
          },
        };
      },
    },
  } as unknown as Stripe;
  const run = () =>
    syncSubscription(
      stripe,
      "sub_one",
      { id: "evt_one", type: "invoice.paid" } as Stripe.Event,
      db,
    );
  return {
    run,
    calls,
    invoiceReads: () => invoiceReads,
    intentReads: () => intentReads,
  };
}

for (const [expected, other] of [
  [500, 999],
  [999, 500],
]) {
  test(`verified ${expected}-cent invoice fulfills at its original order rate`, async () => {
    const f = fixture(expected, expected, expected);
    await f.run();
    assert.deepEqual(f.calls[0], [
      "billing_monthly_order_amount",
      { p_order: "order_one" },
    ]);
    assert.equal(f.calls[1][0], "billing_subscription_sync");
    assert.deepEqual(f.calls[1][1].p, {
      id: "sub_one",
      order_id: "order_one",
      customer_id: "cus_one",
      status: "active",
      cancel_at_period_end: false,
      event_id: "evt_one",
      event_type: "invoice.paid",
      invoice_id: "in_one",
      payment_intent: "pi_one",
      amount_paid: expected,
      period_end: "2027-01-15T08:00:00.000Z",
    });
    assert.equal(f.intentReads(), 1);
  });

  test(`rejects a ${other}-cent item on a ${expected}-cent order`, async () => {
    const f = fixture(expected, other, other);
    await assert.rejects(f.run(), /Unexpected subscription price/);
    assert.equal(f.calls.length, 1);
    assert.equal(f.invoiceReads(), 0);
  });

  test(`a wrong invoice amount preserves cancellation but never grants ${expected}-cent access`, async () => {
    const f = fixture(expected, expected, other, { status: "canceled" });
    await f.run();
    const payload = f.calls[1][1].p as Record<string, unknown>;
    assert.equal(payload.status, "canceled");
    assert.equal(payload.invoice_id, undefined);
    assert.equal(payload.amount_paid, undefined);
    assert.equal(f.intentReads(), 0);
  });
}

test("erased order cannot be recreated by a delayed event", async () => {
  const f = fixture(null, 999, 999);
  await f.run();
  assert.equal(f.invoiceReads(), 0);
  assert.equal(f.calls.length, 1);
});

test("mismatched or refunded payments still cannot grant access", async () => {
  const wrongOwner = fixture(999, 999, 999, { customer: "cus_different" });
  await assert.rejects(wrongOwner.run(), /Invoice owner mismatch/);
  assert.equal(wrongOwner.calls.length, 1);
  const refund = fixture(999, 999, 999, { refunded: true });
  await refund.run();
  assert.equal(
    (refund.calls[1][1].p as Record<string, unknown>).invoice_id,
    undefined,
  );
  assert.equal(refund.calls[2][0], "billing_subscription_block");
});
