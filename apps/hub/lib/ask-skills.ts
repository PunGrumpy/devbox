import { SearchFailedError, searchSkills } from "@/lib/skill-search";
import { markSignedOut } from "@/lib/store";

/** Asks skills.sh through the hub, for a field that shows what it finds. */
export const askSkills = async (
  query: string,
  { signal }: { signal: AbortSignal }
) => {
  try {
    return await searchSkills(query, signal);
  } catch (error) {
    if (error instanceof SearchFailedError && error.signedOut) {
      markSignedOut();
    }

    throw error;
  }
};
