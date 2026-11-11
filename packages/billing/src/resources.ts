import { z } from "zod";
const id = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/);
const date = z.iso.datetime({ offset: true });
const minor = z.number().int().nonnegative().max(2000000000);
const metadata = z.object({
  workspaceId: z.string().min(1).optional(),
  requestId: z.string().min(1).optional(),
  offer: z.string().optional(),
});
export const paymentSnapshotSchema = z.object({
  payment_id: id,
  business_id: id,
  status: z.string().nullable(),
  currency: z.string().length(3),
  total_amount: minor,
  tax: minor.nullable(),
  created_at: date,
  updated_at: date,
  customer: z.object({ customer_id: id }),
  metadata,
  subscription_id: id.nullable(),
  checkout_session_id: id.nullable(),
  is_multi_subscription: z.boolean(),
  is_update_payment_method: z.boolean(),
  includes_usage: z.boolean(),
  charge_type: z.string().nullable(),
  service_periods: z
    .array(
      z.object({
        subscription_id: id,
        starts_at: date,
        ends_at: date,
        proration_factor: z.string(),
      }),
    )
    .max(10),
  product_cart: z
    .array(z.object({ product_id: id, quantity: z.number().int().positive() }))
    .max(20)
    .nullable(),
  refund_status: z.enum(["partial", "full"]).nullable(),
  disputes: z.array(z.object({ dispute_status: z.string() })).max(100),
});
export const subscriptionSnapshotSchema = z.object({
  subscription_id: id,
  product_id: id,
  customer: z.object({ customer_id: id }),
  metadata,
  status: z.string(),
  currency: z.string().length(3),
  quantity: z.number().int().positive(),
  recurring_pre_tax_amount: minor,
  previous_billing_date: date,
  next_billing_date: date,
  payment_frequency_count: z.number().int().positive(),
  payment_frequency_interval: z.string(),
  cancel_at_next_billing_date: z.boolean(),
  trial_period_days: z.number().int().nonnegative(),
  tax_inclusive: z.boolean(),
});
export type PaymentSnapshot = z.infer<typeof paymentSnapshotSchema>;
export type SubscriptionSnapshot = z.infer<typeof subscriptionSnapshotSchema>;
