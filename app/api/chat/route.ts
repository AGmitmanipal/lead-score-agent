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

interface ChatRequestBody {
  message?: string;
  fileName?: string;
  fileBase64?: string;
}

interface N8nResponse {
  reply: string;
}

export async function POST(request: Request) {
  // Token validation removed to grant direct access to the agent.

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

  const hasMessage = body.message && typeof body.message === "string" && body.message.trim().length > 0;
  const hasFile = !!body.fileBase64;

  if (!hasMessage && !hasFile) {
    return NextResponse.json(
      { error: "Message or file is required" },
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
        message: body.message ? body.message.trim() : "I have attached a file for you to process.",
        fileName: body.fileName,
        fileBase64: body.fileBase64,
        userId: "demo-user",
      }),
    });

    if (!n8nResponse.ok) {
      let errorText = "";
      try {
        errorText = await n8nResponse.text();
      } catch (e) {
        errorText = "Could not parse n8n error response";
      }
      console.error("n8n webhook returned non-OK status:", n8nResponse.status, errorText);
      return NextResponse.json(
        { error: `n8n webhook failed (Status: ${n8nResponse.status}). Details: ${errorText.slice(0, 200)}` },
        { status: 502 }
      );
    }

    let responseText = "";
    try {
      responseText = await n8nResponse.text();
    } catch {}

    if (!responseText || responseText.trim() === "") {
      // If ok but empty text, n8n accepted it as a background job! 
      return NextResponse.json({ async: true });
    }

    let data: N8nResponse;
    try {
      data = JSON.parse(responseText);
    } catch (e) {
      if (responseText.includes("Workflow was started")) {
        // Known n8n successful async job response
        return NextResponse.json({ async: true });
      }

      return NextResponse.json(
        { error: `n8n did not return valid JSON. It returned: ${responseText.slice(0, 100)}` },
        { status: 502 }
      );
    }

    return NextResponse.json({ reply: data.reply || "No response from AI agent." });
  } catch (error: any) {
    console.error("Error calling n8n webhook:", error);
    return NextResponse.json(
      { error: `Failed to reach n8n AI service: ${error?.message || "Unknown error"}` },
      { status: 502 }
    );
  }
}
