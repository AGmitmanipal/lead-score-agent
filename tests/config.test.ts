import test from "node:test";
import assert from "node:assert/strict";
import {
  getConfiguredProvider,
  getLimits,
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

test("SCORING_CONCURRENCY defaults to 2 and clamps between 1 and 5", () => {
  const previous = process.env.SCORING_CONCURRENCY;
  try {
    delete process.env.SCORING_CONCURRENCY;
    assert.equal(getLimits().scoringConcurrency, 2);

    process.env.SCORING_CONCURRENCY = "0";
    assert.equal(getLimits().scoringConcurrency, 1);

    process.env.SCORING_CONCURRENCY = "25";
    assert.equal(getLimits().scoringConcurrency, 5);

    process.env.SCORING_CONCURRENCY = "invalid";
    assert.equal(getLimits().scoringConcurrency, 2);
  } finally {
    if (previous === undefined) delete process.env.SCORING_CONCURRENCY;
    else process.env.SCORING_CONCURRENCY = previous;
  }
});

test("SCORING_RPM_LIMIT defaults to 15 and clamps between 1 and 120", () => {
  const previous = process.env.SCORING_RPM_LIMIT;
  try {
    delete process.env.SCORING_RPM_LIMIT;
    assert.equal(getLimits().scoringRpmLimit, 15);

    process.env.SCORING_RPM_LIMIT = "0";
    assert.equal(getLimits().scoringRpmLimit, 1);

    process.env.SCORING_RPM_LIMIT = "500";
    assert.equal(getLimits().scoringRpmLimit, 120);

    process.env.SCORING_RPM_LIMIT = "invalid";
    assert.equal(getLimits().scoringRpmLimit, 15);
  } finally {
    if (previous === undefined) delete process.env.SCORING_RPM_LIMIT;
    else process.env.SCORING_RPM_LIMIT = previous;
  }
});
