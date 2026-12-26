import { randomInt } from "node:crypto";

/**
 * A made-up client address, sent as X-Forwarded-For. Sign-in is limited per client address,
 * so tests that each have their own do not use up one another's attempts. The range
 * (198.18.0.0/15) is reserved for testing and belongs to no real host.
 */
export function randomClientAddress(): string {
  return `198.${randomInt(18, 20)}.${randomInt(0, 256)}.${randomInt(1, 255)}`;
}

export function forwardedHeaders(address: string): Record<string, string> {
  return { "X-Forwarded-For": address };
}
