import { generateKeyPairSync, createSign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyIdToken } from "./account";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
const keys = { k1: publicKey.export({ type: "spki", format: "pem" }).toString() };
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const NOW = 1_800_000_000_000;
const sec = NOW / 1000;

function token(claims: object, key = privateKey, head: object = { alg: "RS256", kid: "k1" }) {
  const unsigned = `${b64(head)}.${b64(claims)}`;
  return `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(key, "base64url")}`;
}
const good = { aud: "proj", iss: "https://securetoken.google.com/proj", sub: "user123", iat: sec - 10, exp: sec + 3000 };

describe("family account sign-in token", () => {
  it("accepts a valid token and returns the account id", async () => {
    expect(await verifyIdToken(token(good), "proj", keys, NOW)).toBe("user123");
  });
  it("rejects a token signed by someone else", async () => {
    expect(await verifyIdToken(token(good, other.privateKey), "proj", keys, NOW)).toBeNull();
  });
  it("rejects another project, an expired token, an unknown key and an unsigned token", async () => {
    expect(await verifyIdToken(token({ ...good, aud: "else" }), "proj", keys, NOW)).toBeNull();
    expect(await verifyIdToken(token({ ...good, iss: "https://securetoken.google.com/else" }), "proj", keys, NOW)).toBeNull();
    expect(await verifyIdToken(token({ ...good, exp: sec - 1 }), "proj", keys, NOW)).toBeNull();
    expect(await verifyIdToken(token(good, privateKey, { alg: "RS256", kid: "nope" }), "proj", keys, NOW)).toBeNull();
    expect(await verifyIdToken(`${b64({ alg: "none", kid: "k1" })}.${b64(good)}.`, "proj", keys, NOW)).toBeNull();
  });
  it("rejects an account id that could not be a file name", async () => {
    expect(await verifyIdToken(token({ ...good, sub: "../x" }), "proj", keys, NOW)).toBeNull();
  });
});
