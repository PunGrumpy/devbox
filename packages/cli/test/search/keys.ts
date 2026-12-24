import { createPrivateKey } from "node:crypto";

const PKCS8 = "302e020100300506032b657004220420";

/** A hub's private key made of one byte, the same each time. */
export const keyFrom = (byte: number) =>
  createPrivateKey({
    key: Buffer.concat([Buffer.from(PKCS8, "hex"), Buffer.alloc(32, byte)]),
    format: "der",
    type: "pkcs8",
  });
