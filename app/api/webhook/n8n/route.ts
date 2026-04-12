import { NextResponse } from "next/server";
import { pushMessage } from "@/lib/asyncMessageStore";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    
    // We expect n8n to send { "userId": "...", "reply": "..." }
    const userId = body.userId || "demo-user";
    const reply = body.reply || "Processing complete.";

    pushMessage(userId, reply);

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Failed to parse n8n webhook payload", err);
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }
}
