"use server";

import { revalidatePath } from "next/cache";

import { requireActionUser } from "@/features/auth/server/dal";
import { runAction, type ActionResult } from "@/lib/action-result";
import { UserFacingError } from "@/lib/errors";

import {
  issueRefundSchema,
  orderOnlySchema,
  recordSettlementSchema,
  reducePriceSchema,
  rejectRefundSchema,
  reportCashSchema,
  requestRefundSchema,
  resolveRefundSchema,
  resolveReviewSchema,
  respondCashSchema,
  simulatePaymentSchema,
  startCheckoutSchema,
} from "../schemas";
import { reducePrice } from "./adjustments";
import { reportCash, respondToCash } from "./cash";
import { reconcileAttempt, refreshOwnAttempt, simulatePayment, startCheckout } from "./checkout";
import type { CheckoutForm } from "./providers/types";
import { issueRefund, rejectRefundRequest, requestRefund, resolveRefund, resolveReview } from "./refunds";
import { recordSettlement } from "./settlements";

/*
 * Who is acting always comes from the session, and amounts from the server's
 * own records. The workflows re-check ownership, role and state.
 */
function refresh() {
  revalidatePath("/[lang]/customer", "layout");
  revalidatePath("/[lang]/technician", "layout");
  revalidatePath("/[lang]/admin", "layout");
}

const adminActor = async () => {
  const user = await requireActionUser(["admin"]);
  return { uid: user.uid, role: user.role };
};

export async function startCheckoutAction(values: unknown): Promise<ActionResult<CheckoutForm>> {
  return runAction(async () => {
    const user = await requireActionUser(["customer"]);
    return (await startCheckout(user.uid, startCheckoutSchema.parse(values))).checkout;
  });
}

export async function refreshPaymentAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["customer"]);
    await refreshOwnAttempt(user.uid, orderOnlySchema.parse(values).orderId);
    refresh();
    return undefined;
  });
}

export async function simulatePaymentAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["customer"]);
    const { orderId, outcome } = simulatePaymentSchema.parse(values);
    await simulatePayment(user.uid, orderId, outcome);
    refresh();
    return undefined;
  });
}

export async function reportCashAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["technician"]);
    await reportCash(user.uid, reportCashSchema.parse(values));
    refresh();
    return undefined;
  });
}

export async function respondCashAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["customer", "technician"]);
    await respondToCash({ uid: user.uid, role: user.role as "customer" | "technician" }, respondCashSchema.parse(values));
    refresh();
    return undefined;
  });
}

export async function requestRefundAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["customer"]);
    await requestRefund(user.uid, requestRefundSchema.parse(values));
    refresh();
    return undefined;
  });
}

export async function reducePriceAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    await reducePrice(await adminActor(), reducePriceSchema.parse(values));
    refresh();
    return undefined;
  });
}

export async function issueRefundAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { id, status } = await issueRefund(await adminActor(), issueRefundSchema.parse(values));
    refresh();
    if (status === "failed") throw new UserFacingError("PayHere refused the refund. Nothing was refunded; see the refund's details.");
    if (status === "needs_review") {
      throw new UserFacingError(`PayHere didn't give a clear answer for refund ${id}. Check its dashboard before trying again.`);
    }
    return undefined;
  });
}

export async function rejectRefundAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    await rejectRefundRequest(await adminActor(), rejectRefundSchema.parse(values));
    refresh();
    return undefined;
  });
}

export async function resolveRefundAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    await resolveRefund(await adminActor(), resolveRefundSchema.parse(values));
    refresh();
    return undefined;
  });
}

export async function resolveReviewAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    await resolveReview(await adminActor(), resolveReviewSchema.parse(values));
    refresh();
    return undefined;
  });
}

export async function lookupPaymentAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    await adminActor();
    const looked = await reconcileAttempt(orderOnlySchema.parse(values).orderId);
    refresh();
    if (!looked) throw new UserFacingError("Status lookup isn't set up for this payment. Check PayHere's dashboard.");
    return undefined;
  });
}

export async function recordSettlementAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    await recordSettlement(await adminActor(), recordSettlementSchema.parse(values));
    refresh();
    return undefined;
  });
}
