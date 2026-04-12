/**
 * POST /api/razorpay/webhook
 *
 * Receives Razorpay webhook events for server-side payment confirmation.
 * This acts as a secondary confirmation channel — even if the client-side
 * verify-payment call fails (e.g., network issue), the webhook ensures
 * the token gets confirmed.
 *
 * Razorpay signs webhook payloads with HMAC-SHA256 using the webhook secret
 * configured in the Razorpay dashboard. The signature is in the
 * X-Razorpay-Signature header.
 *
 * We only process `payment.captured` events here.
 */

import { NextResponse } from "next/server";
import { verifyWebhookSignature } from "@/lib/razorpay";
import { confirmTokenByOrderId } from "@/lib/tokenStore";

// Razorpay webhook payload types (only the fields we need)
interface RazorpayWebhookPayload {
  event: string;
  payload: {
    payment: {
      entity: {
        id: string;
        order_id: string;
        status: string;
      };
    };
  };
}

export async function POST(request: Request) {
  try {
    // Read the raw body as text — we need the exact string for signature verification
    const rawBody = await request.text();
    const signature = request.headers.get("X-Razorpay-Signature");

    if (!signature) {
      return NextResponse.json(
        { error: "Missing webhook signature" },
        { status: 400 }
      );
    }

    // Verify the webhook signature
    const isValid = verifyWebhookSignature(rawBody, signature);
    if (!isValid) {
      return NextResponse.json(
        { error: "Invalid webhook signature" },
        { status: 400 }
      );
    }

    const payload = JSON.parse(rawBody) as RazorpayWebhookPayload;

    // Only handle payment.captured events
    if (payload.event === "payment.captured") {
      const orderId = payload.payload.payment.entity.order_id;

      // Confirm the token associated with this order
      const confirmed = confirmTokenByOrderId(orderId);

      if (!confirmed) {
        // This can happen if the webhook fires before verify-payment,
        // or if the token was never created. Log it but still return 200
        // to acknowledge receipt (Razorpay retries on non-2xx).
        console.warn(
          `Webhook: No token found for order ${orderId}. ` +
          `This may happen if webhook fires before client verification.`
        );
      }
    }

    // Always return 200 to acknowledge receipt — Razorpay retries on failure
    return NextResponse.json({ status: "ok" });
  } catch (error) {
    console.error("Webhook processing error:", error);
    // Still return 200 to prevent Razorpay from retrying on parse errors
    return NextResponse.json({ status: "error" }, { status: 200 });
  }
}
