import { NextResponse } from "next/server";
import { getGeminiModel, isGeminiConfigured } from "@/lib/config";
import { testGeminiConnection } from "@/lib/gemini";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const runTest = searchParams.get("test") === "true";

  const configured = isGeminiConfigured();
  const model = getGeminiModel();

  if (!configured) {
    return NextResponse.json({
      configured: false,
      message:
        "GEMINI_API_KEY is not configured in .env.local. Running in deterministic local mock mode unless configured.",
      model,
    });
  }

  if (runTest) {
    const testResult = await testGeminiConnection();
    return NextResponse.json({
      configured: true,
      model,
      test: testResult,
    });
  }

  return NextResponse.json({
    configured: true,
    message: "Gemini API key is set.",
    model,
  });
}
