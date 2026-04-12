"use client";

import { useState, useRef, useEffect } from "react";

/**
 * ChatUI — full-screen chat interface component.
 *
 * Sends messages to /api/chat with the Bearer token.
 * Displays conversation history with user bubbles on the right
 * and AI bubbles on the left.
 */

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  fileName?: string;
  timestamp: Date;
}

export default function ChatUI() {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      role: "assistant",
      content: "Hello! I'm your AI assistant. How can I help you today?",
      timestamp: new Date(),
    },
  ]);
  const [input, setInput] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Poll for async messages
  useEffect(() => {
    const pollInterval = setInterval(async () => {
      try {
        const res = await fetch("/api/chat/poll?userId=demo-user");
        if (!res.ok) return;
        const data = await res.json();
        if (data.replies && data.replies.length > 0) {
          const newMessages = data.replies.map((replyText: string) => ({
            id: `assistant-async-${Date.now()}-${Math.random()}`,
            role: "assistant" as const,
            content: replyText,
            timestamp: new Date(),
          }));
          setMessages((prev) => [...prev, ...newMessages]);
          setIsLoading(false); // End loading state naturally when async finishes
        }
      } catch (e) { }
    }, 2500);

    return () => clearInterval(pollInterval);
  }, []);

  // Auto-scroll to the latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Auto-resize textarea as user types
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    // Reset height to auto so it shrinks when text is deleted
    e.target.style.height = "auto";
    // Set to scrollHeight to expand, capped at 120px
    e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
  };

  const sendMessage = async () => {
    const trimmed = input.trim();
    if ((!trimmed && !file) || isLoading) return;

    let fileBase64: string | undefined;
    let fileName: string | undefined;

    if (file) {
      fileName = file.name;
      // Convert to base64
      fileBase64 = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = (e) => resolve(e.target?.result as string);
        reader.readAsDataURL(file);
      });
    }

    // Add user message to the conversation
    const userMessage: Message = {
      id: `user-${Date.now()}`,
      role: "user",
      content: trimmed,
      fileName: fileName,
      timestamp: new Date(),
    };
    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setFile(null);
    setError(null);
    setIsLoading(true);

    // Reset textarea height
    if (inputRef.current) {
      inputRef.current.style.height = "auto";
    }

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message: trimmed, fileName, fileBase64 }),
      });


      if (!res.ok) {
        let errorMsg = "Failed to get response";
        try {
          const errData = await res.json();
          if (errData.error) errorMsg = errData.error;
        } catch (_) { }
        throw new Error(errorMsg);
      }

      const data = (await res.json()) as { reply?: string, async?: boolean };

      if (data.async) {
        // Leave isLoading as true, let the polling pick up the result
        return;
      }

      if (data.reply) {
        const assistantMessage: Message = {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          content: data.reply,
          timestamp: new Date(),
        };
        setMessages((prev) => [...prev, assistantMessage]);
      }
      setIsLoading(false);
    } catch (err: any) {
      setError(err?.message || "Failed to send message. Please try again.");
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Send on Enter, allow Shift+Enter for new lines
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const handleLogout = () => {
    window.location.href = "/";
  };

  return (
    <div className="chat-container">
      {/* Header */}
      <header className="chat-header">
        <div className="chat-header-left">
          <div className="chat-avatar">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.455 2.456L21.75 6l-1.036.259a3.375 3.375 0 00-2.455 2.456z"
              />
            </svg>
          </div>
          <div>
            <h1 className="chat-header-title">AI Assistant</h1>
            <p className="chat-header-status">
              <span className="chat-status-dot" />
              Online
            </p>
          </div>
        </div>
        <button onClick={handleLogout} className="chat-logout-button" id="logout-button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="chat-logout-icon">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9"
            />
          </svg>
          Logout
        </button>
      </header>

      {/* Messages area */}
      <main className="chat-messages" id="chat-messages">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`chat-message ${msg.role === "user" ? "chat-message-user" : "chat-message-assistant"}`}
          >
            {msg.role === "assistant" && (
              <div className="chat-message-avatar">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z"
                  />
                </svg>
              </div>
            )}
            <div
              className={`chat-bubble ${msg.role === "user" ? "chat-bubble-user" : "chat-bubble-assistant"}`}
            >
              {msg.fileName && (
                <div className="chat-bubble-file" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: msg.content ? '0.5rem' : '0', padding: '0.5rem', backgroundColor: 'rgba(0,0,0,0.1)', borderRadius: '0.25rem', fontSize: '0.875rem' }}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="16" height="16">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.182 15.182a4.5 4.5 0 01-6.364 0 4.5 4.5 0 010-6.364L12 5.636a3 3 0 114.243 4.243l-6.364 6.364a1.5 1.5 0 11-2.121-2.121l5.656-5.656" />
                  </svg>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '200px' }}>{msg.fileName}</span>
                </div>
              )}
              {msg.content && <p className="chat-bubble-text">{msg.content}</p>}
              <time className="chat-bubble-time">
                {msg.timestamp.toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
            </div>
          </div>
        ))}

        {/* Typing indicator */}
        {isLoading && (
          <div className="chat-message chat-message-assistant">
            <div className="chat-message-avatar">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z"
                />
              </svg>
            </div>
            <div className="chat-bubble chat-bubble-assistant">
              <div className="chat-typing-indicator">
                <span className="chat-typing-dot" />
                <span className="chat-typing-dot" />
                <span className="chat-typing-dot" />
              </div>
            </div>
          </div>
        )}

        {/* Error message */}
        {error && (
          <div className="chat-error">
            <p>{error}</p>
            <button onClick={() => setError(null)} className="chat-error-dismiss">
              Dismiss
            </button>
          </div>
        )}

        <div ref={messagesEndRef} />
      </main>

      {/* Input area */}
      <footer className="chat-input-area">
        {file && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.5rem 1rem', background: 'var(--surface-sunken)', borderRadius: '0.5rem', marginBottom: '0.5rem', fontSize: '0.875rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="16" height="16">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.182 15.182a4.5 4.5 0 01-6.364 0 4.5 4.5 0 010-6.364L12 5.636a3 3 0 114.243 4.243l-6.364 6.364a1.5 1.5 0 11-2.121-2.121l5.656-5.656" />
              </svg>
              {file.name}
            </div>
            <button onClick={() => setFile(null)} style={{ background: 'none', border: 'none', color: 'var(--foreground-muted)', cursor: 'pointer' }}>✕</button>
          </div>
        )}
        <div className="chat-input-wrapper">
          <input
            type="file"
            ref={fileInputRef}
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            style={{ display: 'none' }}
            accept=".xlsx,.xls,.csv"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '2.5rem', height: '2.5rem', borderRadius: '50%', background: 'transparent', border: 'none', color: 'var(--foreground-muted)', cursor: 'pointer', transition: 'color 0.2s', padding: 0 }}
            title="Attach Excel File"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="20" height="20">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.182 15.182a4.5 4.5 0 01-6.364 0 4.5 4.5 0 010-6.364L12 5.636a3 3 0 114.243 4.243l-6.364 6.364a1.5 1.5 0 11-2.121-2.121l5.656-5.656" />
            </svg>
          </button>
          <textarea
            ref={inputRef}
            value={input}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder="Type your message..."
            rows={1}
            disabled={isLoading}
            className="chat-input"
            id="chat-input"
          />
          <button
            onClick={sendMessage}
            disabled={isLoading || (!input.trim() && !file)}
            className="chat-send-button"
            id="send-message-button"
          >
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M3.478 2.404a.75.75 0 00-.926.941l2.432 7.905H13.5a.75.75 0 010 1.5H4.984l-2.432 7.905a.75.75 0 00.926.94 60.519 60.519 0 0018.445-8.986.75.75 0 000-1.218A60.517 60.517 0 003.478 2.404z" />
            </svg>
          </button>
        </div>
        <p className="chat-input-hint">
          Press Enter to send · Shift + Enter for new line
        </p>
      </footer>
    </div>
  );
}
