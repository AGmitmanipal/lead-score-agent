export const DEFAULT_SCORING_RPM_LIMIT = 15;
export const MIN_SCORING_RPM_LIMIT = 1;
export const MAX_SCORING_RPM_LIMIT = 120;

export function clampScoringRpmLimit(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_SCORING_RPM_LIMIT;
  return Math.min(
    MAX_SCORING_RPM_LIMIT,
    Math.max(MIN_SCORING_RPM_LIMIT, Math.floor(num))
  );
}

export interface RateLimiter {
  acquire: () => Promise<void>;
}

/**
 * Sliding-window rate limiter (per job in the active browser tab).
 * Ensures at most `maxRequestsPerMinute` requests start within any 60-second
 * window, serializing `acquire()` calls so concurrent workers cannot burst past
 * the limit simultaneously.
 */
export function createSlidingWindowRateLimiter(params: {
  maxRequestsPerMinute: number;
  windowMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): RateLimiter {
  const limit = clampScoringRpmLimit(params.maxRequestsPerMinute);
  const windowMs = params.windowMs ?? 60_000;
  const now = params.now ?? (() => Date.now());
  const sleep =
    params.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  const timestamps: number[] = [];
  let queue: Promise<void> = Promise.resolve();

  const acquire = (): Promise<void> => {
    const next = queue.then(async () => {
      while (true) {
        const currentTime = now();
        // Drop timestamps outside the active sliding window
        while (timestamps.length > 0 && currentTime - timestamps[0] >= windowMs) {
          timestamps.shift();
        }

        if (timestamps.length < limit) {
          timestamps.push(currentTime);
          return;
        }

        const waitMs = Math.max(1, windowMs - (currentTime - timestamps[0]));
        await sleep(waitMs);
      }
    });

    queue = next.catch(() => {
      // Keep queue healthy if sleep/clock throws
    });
    return next;
  };

  return { acquire };
}
