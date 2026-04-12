"use client";

import { useState } from "react";

/**
 * PricingCard — the main CTA component on the landing page.
 *
 * Handles the full Razorpay checkout flow:
 * 1. Creates an order via our API
 * 2. Opens the Razorpay checkout modal
 * 3. On success, verifies the payment server-side
 * 4. Stores the access token and redirects to /chat
 */

interface PricingFeature {
  text: string;
  included: boolean;
}

const FEATURES: PricingFeature[] = [
  { text: "Unlimited AI conversations", included: true },
  { text: "Powered by advanced AI agents", included: true },
  { text: "Instant access after payment", included: true },
  { text: "Secure & private chats", included: true },
  { text: "24/7 availability", included: true },
];

export default function PricingCard() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePayment = async () => {
    setLoading(true);
    setError(null);

    try {
      // Step 1: Create an order on our server
      const orderRes = await fetch("/api/razorpay/create-order", {
        method: "POST",
      });

      if (!orderRes.ok) {
        throw new Error("Failed to create order. Please try again.");
      }

      const orderData = (await orderRes.json()) as {
        orderId: string;
        amount: number;
        currency: string;
      };

      // Step 2: Check if Razorpay SDK is loaded
      if (typeof window.Razorpay === "undefined") {
        throw new Error(
          "Payment system is loading. Please wait a moment and try again."
        );
      }

      // Step 3: Open the Razorpay checkout modal
      const razorpay = new window.Razorpay({
        key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ?? "",
        amount: orderData.amount,
        currency: orderData.currency,
        name: "AI Chat Agent",
        description: "Lifetime access to AI Chat",
        order_id: orderData.orderId,
        handler: async (response: RazorpayPaymentResponse) => {
          // Step 4: Verify payment on our server
          try {
            const verifyRes = await fetch("/api/razorpay/verify-payment", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              }),
            });

            if (!verifyRes.ok) {
              throw new Error("Payment verification failed.");
            }

            const verifyData = (await verifyRes.json()) as {
              token: string;
              success: boolean;
            };

            // Step 5: Store token and redirect to chat
            localStorage.setItem("access_token", verifyData.token);
            window.location.href = "/chat";
          } catch (verifyError) {
            setError(
              verifyError instanceof Error
                ? verifyError.message
                : "Payment verification failed."
            );
            setLoading(false);
          }
        },
        prefill: {
          name: "",
          email: "",
          contact: "",
        },
        theme: {
          color: "#7c3aed",
        },
        modal: {
          ondismiss: () => {
            setLoading(false);
          },
        },
      });

      razorpay.open();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
      setLoading(false);
    }
  };

  return (
    <div className="pricing-card">
      {/* Decorative glow */}
      <div className="pricing-card-glow" />

      <div className="pricing-card-content">
        {/* Badge */}
        <div className="pricing-badge">
          <span className="pricing-badge-dot" />
          Most Popular
        </div>

        {/* Price */}
        <div className="pricing-header">
          <h2 className="pricing-title">Pro Access</h2>
          <div className="pricing-amount">
            <span className="pricing-currency">₹</span>
            <span className="pricing-value">9</span>
          </div>
          <p className="pricing-period">one-time payment</p>
        </div>

        {/* Divider */}
        <div className="pricing-divider" />

        {/* Features */}
        <ul className="pricing-features">
          {FEATURES.map((feature) => (
            <li key={feature.text} className="pricing-feature-item">
              <svg
                className="pricing-check-icon"
                viewBox="0 0 20 20"
                fill="currentColor"
              >
                <path
                  fillRule="evenodd"
                  d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                  clipRule="evenodd"
                />
              </svg>
              {feature.text}
            </li>
          ))}
        </ul>

        {/* CTA Button */}
        <button
          onClick={handlePayment}
          disabled={loading}
          className="pricing-cta-button"
          id="get-access-button"
        >
          {loading ? (
            <span className="pricing-loading">
              <svg className="pricing-spinner" viewBox="0 0 24 24">
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                  fill="none"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                />
              </svg>
              Processing...
            </span>
          ) : (
            "Get Access →"
          )}
        </button>

        {/* Error display */}
        {error && (
          <p className="pricing-error" role="alert">
            {error}
          </p>
        )}

        {/* Trust badge */}
        <p className="pricing-trust">
          <svg className="pricing-lock-icon" viewBox="0 0 20 20" fill="currentColor">
            <path
              fillRule="evenodd"
              d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z"
              clipRule="evenodd"
            />
          </svg>
          Secured by Razorpay
        </p>
      </div>
    </div>
  );
}
