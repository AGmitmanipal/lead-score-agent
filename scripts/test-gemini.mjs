import fs from "fs";
import path from "path";
import { GoogleGenAI } from "@google/genai";

// Load .env.local if present
try {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, "utf-8");
    for (const line of envContent.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx !== -1) {
        const key = trimmed.slice(0, eqIdx).trim();
        const val = trimmed.slice(eqIdx + 1).trim();
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  }
} catch {
  // Ignore
}

async function main() {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";

  console.log("-----------------------------------------");
  console.log(" Gemini API Integration Diagnostic Tool");
  console.log("-----------------------------------------");

  if (!apiKey || apiKey === "your_gemini_api_key_here") {
    console.error("❌ GEMINI_API_KEY is not set (or still has placeholder value) in .env.local.");
    console.log("👉 Step 1: Get your free Gemini API key from https://aistudio.google.com/app/apikey");
    console.log("👉 Step 2: Open .env.local and replace 'your_gemini_api_key_here' with your real API key");
    console.log("👉 Step 3: Run 'npm run test:gemini' again to verify!");
    process.exit(1);
  }

  console.log(`🔑 API Key found: ${apiKey.slice(0, 8)}...${apiKey.slice(-4)}`);
  console.log(`🤖 Testing model: ${model}`);

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model,
      contents: "Hello Gemini! Confirm you are working by responding with 'Gemini API is online and functional!'.",
    });

    console.log("\n✅ Response from Gemini:");
    console.log(response.text?.trim());
    console.log("\n🎉 Gemini API integration is working successfully!");
  } catch (error) {
    console.error("\n❌ Failed to connect to Gemini API:");
    console.error(error.message || error);
    process.exit(1);
  }
}

main();
