import test from "node:test";
import assert from "node:assert/strict";
import {
  getConfiguredProvider,
  isGeminiConfigured,
  isWebResearchConfigured,
} from "../lib/config";

test("server-side key placeholders do not enable external providers", () => {
  const previousGeminiKey = process.env.GEMINI_API_KEY;
  const previousTavilyKey = process.env.TAVILY_API_KEY;
  const previousProvider = process.env.SCORING_PROVIDER;
  process.env.GEMINI_API_KEY = "your_gemini_api_key_here";
  process.env.TAVILY_API_KEY = "your_tavily_api_key_here";
  process.env.SCORING_PROVIDER = "gemini";
  try {
    assert.equal(isGeminiConfigured(), false);
    assert.equal(isWebResearchConfigured(), false);
    assert.equal(getConfiguredProvider(), "mock");
  } finally {
    if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGeminiKey;
    if (previousTavilyKey === undefined) delete process.env.TAVILY_API_KEY;
    else process.env.TAVILY_API_KEY = previousTavilyKey;
    if (previousProvider === undefined) delete process.env.SCORING_PROVIDER;
    else process.env.SCORING_PROVIDER = previousProvider;
  }
});
