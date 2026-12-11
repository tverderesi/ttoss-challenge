import { createHmac, type KeyObject } from "node:crypto";
import { isIP } from "node:net";

const votingWindowMs = 24 * 60 * 60_000;

function canonicalAddress(address: string) {
  const version = isIP(address);
  if (version === 4) return address;
  if (version !== 6 || address.includes("%")) return null;

  // The URL serializer canonicalizes equivalent IPv6 spellings.
  const normalized = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  const mapped = /^::ffff:([\da-f]{1,4}):([\da-f]{1,4})$/.exec(normalized);
  if (!mapped) return normalized;
  const upper = Number.parseInt(mapped[1], 16);
  const lower = Number.parseInt(mapped[2], 16);
  return [upper >> 8, upper & 255, lower >> 8, lower & 255].join(".");
}

/**
 * Stage an anonymous actor from a verified transport address, never a request field.
 * All replicas must share a deployment-specific, random secret for the whole UTC day.
 */
export function issueAnonymousVideoActor(secret: KeyObject, trustedAddress: string | undefined, now: Date) {
  const timestamp = now.getTime();
  const expiresAt = new Date((Math.floor(timestamp / votingWindowMs) + 1) * votingWindowMs);
  if (secret.type !== "secret" || (secret.symmetricKeySize ?? 0) < 32 ||
      !Number.isFinite(timestamp) || timestamp < 0 || !Number.isFinite(expiresAt.getTime()) || !trustedAddress) {
    return null;
  }
  const address = canonicalAddress(trustedAddress);
  if (!address) return null;
  const key = createHmac("sha256", secret)
    .update(JSON.stringify(["video-rate/anonymous-actor/v1", expiresAt.getTime(), address]))
    .digest("hex");
  return { key, expiresAt };
}
