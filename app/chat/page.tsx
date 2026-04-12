"use client";

import { useEffect, useState } from "react";
import ChatUI from "@/components/ChatUI";

/**
 * Protected chat page — only accessible with a valid access token.
 *
 * On mount, checks localStorage for the access_token. If absent,
 * redirects to the landing page. We use a "checking" state to avoid
 * a flash of the chat UI before the redirect fires.
 */
export default function ChatPage() {
  const [authorized, setAuthorized] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem("access_token");
    if (!token) {
      // No token — send them back to buy access
      window.location.href = "/";
    } else {
      setTimeout(() => {
        setAuthorized(true);
        setChecking(false);
      }, 0);
    }
  }, []);

  // Show a subtle loading state while checking authorization
  if (checking || !authorized) {
    return (
      <div className="chat-container" style={{ alignItems: "center", justifyContent: "center" }}>
        <div style={{ textAlign: "center" }}>
          <div
            style={{
              width: 32,
              height: 32,
              border: "3px solid rgba(124, 58, 237, 0.2)",
              borderTopColor: "#7c3aed",
              borderRadius: "50%",
              animation: "spin 0.8s linear infinite",
              margin: "0 auto 1rem",
            }}
          />
          <p style={{ color: "var(--foreground-muted)", fontSize: "0.875rem" }}>
            Verifying access...
          </p>
        </div>
      </div>
    );
  }

  return <ChatUI />;
}
