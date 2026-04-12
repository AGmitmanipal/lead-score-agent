/**
 * In-memory token store for managing access tokens.
 *
 * Design decisions:
 * - Uses a Map for O(1) lookups by token value.
 * - A secondary Map indexes orderId -> token for webhook-based confirmation
 *   (webhooks only know the orderId, not the token).
 * - Tokens start as unconfirmed; the verify-payment route marks them confirmed
 *   immediately. The webhook provides a secondary confirmation path.
 * - This is ephemeral — tokens are lost on server restart. For production,
 *   swap this with a database (Redis, Postgres, etc.).
 */

interface TokenRecord {
  orderId: string;
  confirmed: boolean;
  createdAt: number;
}

// Primary store: token string -> record
const tokens = new Map<string, TokenRecord>();

// Reverse index: Razorpay orderId -> token string (for webhook lookups)
const orderIdToToken = new Map<string, string>();

/**
 * Store a newly generated token associated with a Razorpay order.
 * Called after successful payment signature verification.
 */
export function setToken(token: string, orderId: string, confirmed: boolean): void {
  tokens.set(token, {
    orderId,
    confirmed,
    createdAt: Date.now(),
  });
  orderIdToToken.set(orderId, token);
}

/**
 * Retrieve a token record. Returns undefined if the token doesn't exist.
 */
export function getToken(token: string): TokenRecord | undefined {
  return tokens.get(token);
}

/**
 * Validate that a token exists AND has been confirmed.
 * This is the check used on every chat request.
 */
export function isTokenValid(token: string): boolean {
  const record = tokens.get(token);
  return record !== undefined && record.confirmed;
}

/**
 * Mark a token as confirmed using the Razorpay orderId.
 * Called by the webhook handler on `payment.captured` events.
 * Returns true if the token was found and confirmed.
 */
export function confirmTokenByOrderId(orderId: string): boolean {
  const token = orderIdToToken.get(orderId);
  if (!token) return false;

  const record = tokens.get(token);
  if (!record) return false;

  record.confirmed = true;
  return true;
}
