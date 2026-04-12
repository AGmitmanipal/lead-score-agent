import { NextResponse } from "next/server";
import { popMessagesForUser } from "@/lib/asyncMessageStore";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const userId = searchParams.get("userId") || "demo-user";

  const replies = popMessagesForUser(userId);

  return NextResponse.json({ replies });
}
