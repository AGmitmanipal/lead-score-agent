import net from "node:net";

/**
 * Checks whether an IPv4/IPv6 address belongs to a private, loopback, or link-local range.
 * Used to guard optional outbound URL validation against SSRF.
 */
export function isPrivateIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();

  if (
    normalized === "::1" ||
    normalized === "::" ||
    normalized.startsWith("fc") ||
    normalized.startsWith("fd") ||
    normalized.startsWith("fe80:")
  ) {
    return true;
  }

  // IPv4-mapped IPv6 address (e.g. ::ffff:127.0.0.1)
  const v4 = normalized.startsWith("::ffff:")
    ? normalized.slice(7)
    : normalized;

  if (net.isIPv4(v4)) {
    const parts = v4.split(".").map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true; // link-local / cloud metadata
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  }

  return false;
}

/**
 * Validates that an outbound URL uses http/https and does not target localhost,
 * internal hostnames, or private IP addresses.
 */
export function validateSafeExternalUrl(rawUrl: string): {
  safe: boolean;
  url?: URL;
  reason?: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { safe: false, reason: "Invalid URL format" };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { safe: false, reason: "Only http and https URLs are allowed" };
  }

  if (parsed.username || parsed.password) {
    return { safe: false, reason: "Embedded URL credentials are not allowed" };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    return { safe: false, reason: "Local or internal hostnames are blocked" };
  }

  if (net.isIP(host) && isPrivateIp(host)) {
    return { safe: false, reason: "Private or loopback IP addresses are blocked" };
  }

  return { safe: true, url: parsed };
}

/**
 * Neutralizes CSV formula injection (Excel/Sheets evaluating =, +, -, @, \t, \r)
 * and properly quotes CSV fields per RFC 4180.
 */
export function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  const needsFormulaGuard = /^[=+\-@\t\r]/.test(str);
  const safeStr = needsFormulaGuard ? `'${str}` : str;
  const escaped = safeStr.replace(/"/g, '""');
  return `"${escaped}"`;
}
