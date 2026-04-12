"use client";

import { useState } from "react";

/**
 * AccessCard — the main CTA component on the landing page.
 *
 * Provides direct access to the AI chat interface.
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

  const handlePayment = () => {
    setLoading(true);
    // Directly go to chat page
    window.location.href = "/chat";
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

        <div className="pricing-header">
          <h2 className="pricing-title">Pro Access</h2>
          <div className="pricing-amount">
            <span className="pricing-value" style={{ fontSize: '2rem' }}>Free Trial</span>
          </div>
          <p className="pricing-period">unlimited access</p>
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
            "Start Chatting →"
          )}
        </button>



        <p className="pricing-trust">
          Access granted directly
        </p>
      </div>
    </div>
  );
}
