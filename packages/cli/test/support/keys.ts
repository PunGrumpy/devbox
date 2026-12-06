import { generateKeyPairSync } from "node:crypto";

import { publicKeyOf } from "../../src/spoke/signed.ts";

/** A hub's private key whose public key starts with "-", as one key in 64 does. */
export const dashedHubKey = () => {
  for (;;) {
    const { privateKey } = generateKeyPairSync("ed25519");

    if (publicKeyOf(privateKey).startsWith("-")) {
      return privateKey;
    }
  }
};
