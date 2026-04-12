/**
 * POST /api/razorpay/verify-payment
 *
 * Verifies the Razorpay payment signature after checkout completion.
 * If verification passes, generates a secure access token and returns it.
 *
 * Expected body: { razorpay_order_id, razorpay_payment_id, razorpay_signature }
 * Returns: { token, success: true } on success
 *          { error: string } on failure
 */

import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { verifyPaymentSignature } from "@/lib/razorpay";
import { setToken } from "@/lib/tokenStore";

interface VerifyPaymentBody {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as VerifyPaymentBody;

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body;

    // Validate that all required fields are present
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return NextResponse.json(
        { error: "Missing required payment parameters" },
        { status: 400 }
      );
    }

    // Verify the HMAC-SHA256 signature server-side
    const isValid = verifyPaymentSignature(
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature
    );

    if (!isValid) {
      return NextResponse.json(
        { error: "Payment verification failed" },
        { status: 400 }
      );
    }

    // Generate a cryptographically secure random token (32 bytes = 64 hex chars)
    const token = randomBytes(32).toString("hex");

    // Store the token. We mark it confirmed immediately since the signature
    // checked out. The webhook provides a secondary confirmation layer.
    setToken(token, razorpay_order_id, true);

    return NextResponse.json({ token, success: true });
  } catch (error) {
    console.error("Payment verification error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
