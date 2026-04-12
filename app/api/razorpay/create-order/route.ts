/**
 * POST /api/razorpay/create-order
 *
 * Creates a Razorpay order via their REST API.
 * Called by the frontend when the user clicks "Get Access".
 *
 * Returns: { orderId, amount, currency }
 *
 * We hit the Razorpay REST API directly with fetch instead of using the
 * razorpay npm SDK — this keeps the dependency lightweight and aligns
 * with the project constraint of using built-in fetch.
 */

import { NextResponse } from "next/server";

// Amount in paise (INR). 9 INR = 900 paise.
// IMPORTANT: Razorpay expects the amount to be passed in paise.
// If you set it to 9, you are telling Razorpay "charge 9 paise (₹0.09)".
// Their minimum limit is ₹1.00 (100 paise), so calling the API with 9 WILL CRASH.
const AMOUNT_IN_PAISE = 900;
const CURRENCY = "INR";

export async function POST() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    return NextResponse.json(
      { error: "Razorpay credentials not configured" },
      { status: 500 }
    );
  }

  try {
    // Razorpay Orders API uses Basic Auth: base64(key_id:key_secret)
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");

    const response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${auth}`,
      },
      body: JSON.stringify({
        amount: AMOUNT_IN_PAISE,
        currency: CURRENCY,
        // receipt is a merchant-side reference — useful for reconciliation
        receipt: `receipt_${Date.now()}`,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json();
      console.error("Razorpay order creation failed:", errorData);
      return NextResponse.json(
        { error: "Failed to create order" },
        { status: 500 }
      );
    }

    const order = (await response.json()) as { id: string; amount: number; currency: string };

    return NextResponse.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
    });
  } catch (error) {
    console.error("Error creating Razorpay order:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
