/**
 * Razorpay signature verification helpers.
 *
 * Both payment verification and webhook verification use HMAC-SHA256,
 * but with different payloads and secrets:
 *
 * 1. Payment verification:
 *    - Payload: `orderId|paymentId` (pipe-separated)
 *    - Secret: RAZORPAY_KEY_SECRET
 *    - Compared against: razorpay_signature from checkout response
 *
 * 2. Webhook verification:
 *    - Payload: raw request body string
 *    - Secret: RAZORPAY_WEBHOOK_SECRET
 *    - Compared against: X-Razorpay-Signature header
 */

import { createHmac, timingSafeEqual } from "crypto";

/**
 * Verify the Razorpay payment signature after checkout completion.
 * This ensures the payment response wasn't tampered with in transit.
 */
export function verifyPaymentSignature(
  orderId: string,
  paymentId: string,
  signature: string
): boolean {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) {
    throw new Error("RAZORPAY_KEY_SECRET is not configured");
  }

  // Razorpay concatenates orderId and paymentId with a pipe
  const payload = `${orderId}|${paymentId}`;
  const expectedSignature = createHmac("sha256", secret)
    .update(payload)
    .digest("hex");

  // Use timing-safe comparison to prevent timing attacks
  try {
    return timingSafeEqual(
      Buffer.from(expectedSignature, "hex"),
      Buffer.from(signature, "hex")
    );
  } catch {
    // If buffers have different lengths, timingSafeEqual throws — that means invalid
    return false;
  }
}

/**
 * Verify the Razorpay webhook signature.
 * Webhooks use a separate secret configured in the Razorpay dashboard.
 */
export function verifyWebhookSignature(
  body: string,
  signature: string
): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) {
    throw new Error("RAZORPAY_WEBHOOK_SECRET is not configured");
  }

  const expectedSignature = createHmac("sha256", secret)
    .update(body)
    .digest("hex");

  try {
    return timingSafeEqual(
      Buffer.from(expectedSignature, "hex"),
      Buffer.from(signature, "hex")
    );
  } catch {
    return false;
  }
}
