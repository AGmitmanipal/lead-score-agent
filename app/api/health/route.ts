import { NextResponse } from "next/server";
import { getPublicSystemStatus } from "@/lib/config";

export async function GET() {
  return NextResponse.json(getPublicSystemStatus());
}
