import type { OutlineName } from "@/components/icons";

export const NEW_MACHINE_WAYS = ["server", "code", "provider"] as const;

/** How a machine gets to this hub: one that runs what you deploy, one you code on, or one made for you. */
export type NewMachineWay = (typeof NEW_MACHINE_WAYS)[number];

/** What the New machine page says of each way before it is picked. */
export const WAYS: Readonly<
  Record<
    NewMachineWay,
    {
      readonly about: string;
      readonly glyph: OutlineName;
      readonly label: string;
    }
  >
> = {
  code: {
    about: "Gets your agents, apps and tools.",
    glyph: "keyboard",
    label: "A machine I code on",
  },
  provider: {
    about: "From one file, or a hosted box.",
    glyph: "globe",
    label: "Make one at a provider",
  },
  server: {
    about: "Runs projects and databases.",
    glyph: "machines",
    label: "A server I have",
  },
};

/**
 * The ways in the order the page offers them. Only a hub on Cloudflare (`enroll`) makes the codes
 * devboxd joins with, so on any other hub the one that needs none comes first.
 */
export const waysOf: (enroll: boolean) => readonly NewMachineWay[] = (enroll) =>
  enroll ? NEW_MACHINE_WAYS : ["code", "server", "provider"];
