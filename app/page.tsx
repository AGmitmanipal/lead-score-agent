import PricingCard from "@/components/PricingCard";

/**
 * Landing page — the first thing users see.
 *
 * Server Component by default (no "use client"). The PricingCard
 * child is a Client Component that handles the payment flow.
 */
export default function Home() {
  return (
    <div className="landing-page">
      {/* Ambient background glow orbs */}
      <div className="landing-bg-orb landing-bg-orb-1" aria-hidden="true" />
      <div className="landing-bg-orb landing-bg-orb-2" aria-hidden="true" />

      {/* Hero content */}
      <div className="landing-content">
        <div className="landing-badge">
          <span className="landing-badge-dot" />
          AI-Powered Intelligence
        </div>
        <h1 className="landing-title">
          Your Personal{" "}
          <span className="landing-title-gradient">AI Assistant</span>
        </h1>
        <p className="landing-subtitle">
          Get instant, intelligent answers powered by advanced AI agents.
          One simple payment unlocks unlimited conversations.
        </p>
      </div>

      {/* Pricing + payment flow */}
      <PricingCard />
    </div>
  );
}
