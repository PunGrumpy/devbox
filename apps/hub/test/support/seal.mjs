import { newSealKey, unseal } from "../../../../packages/machine/src/seal.ts";

const { key, sealed } = await Bun.stdin.json();

const openedBy = async ({ at, value }) => {
  try {
    return await unseal(key, at, value);
  } catch {
    return null;
  }
};

process.stdout.write(
  JSON.stringify(
    key === null ? await newSealKey() : await Promise.all(sealed.map(openedBy))
  )
);
