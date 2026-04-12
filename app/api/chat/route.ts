/**
 * POST /api/chat
 *
 * Authenticated chat endpoint. Validates the Bearer token, then forwards
 * the user's message to the n8n webhook. Returns the AI reply.
 *
 * Expected headers: Authorization: Bearer <token>
 * Expected body: { message: string }
 * Returns: { reply: string }
 *
 * The n8n webhook receives { message, userId } where userId is the token
 * (acting as a session identifier). n8n processes this through an AI Agent
 * node and returns { reply: string }.
 */

import { NextResponse } from "next/server";
import { isTokenValid } from "@/lib/tokenStore";

interface ChatRequestBody {
  message: string;
}

interface N8nResponse {
  reply: string;
}

export async function POST(request: Request) {
  // Extract and validate the Bearer token
  const authHeader = request.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return NextResponse.json(
      { error: "Missing or invalid authorization header" },
      { status: 401 }
    );
  }

  const token = authHeader.slice(7); // Remove "Bearer " prefix

  if (!isTokenValid(token)) {
    return NextResponse.json(
      { error: "Invalid or unconfirmed access token" },
      { status: 401 }
    );
  }

  // Parse the message from the request body
  let body: ChatRequestBody;
  try {
    body = (await request.json()) as ChatRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 }
    );
  }

  if (!body.message || typeof body.message !== "string" || body.message.trim().length === 0) {
    return NextResponse.json(
      { error: "Message is required" },
      { status: 400 }
    );
  }

  const webhookUrl = process.env.N8N_WEBHOOK_URL;
  if (!webhookUrl) {
    console.error("N8N_WEBHOOK_URL is not configured");
    return NextResponse.json(
      { error: "Chat service is not configured" },
      { status: 500 }
    );
  }

  try {
    // Forward the message to n8n, using the token as a userId/session identifier
    const n8nResponse = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: body.message.trim(),
        userId: token,
      }),
    });

    if (!n8nResponse.ok) {
      console.error("n8n webhook returned non-OK status:", n8nResponse.status);
      return NextResponse.json(
        { error: "Failed to get AI response" },
        { status: 502 }
      );
    }

    const data = (await n8nResponse.json()) as N8nResponse;

    return NextResponse.json({ reply: data.reply || "No response from AI agent." });
  } catch (error) {
    console.error("Error calling n8n webhook:", error);
    return NextResponse.json(
      { error: "Failed to reach AI service" },
      { status: 502 }
    );
  }
}
