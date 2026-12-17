import { randomBytes } from "node:crypto";
import { CROCKFORD } from "./constants.js";

/** Generate an 8-char Crockford base32 id. */
export function newOutputId(): string {
  const bytes = randomBytes(5); // 40 bits → 8 base32 chars
  let value = 0n;
  for (const b of bytes) {
    value = (value << 8n) | BigInt(b);
  }
  let out = "";
  for (let i = 0; i < 8; i++) {
    out = CROCKFORD[Number(value & 0x1fn)] + out;
    value >>= 5n;
  }
  return out;
}
