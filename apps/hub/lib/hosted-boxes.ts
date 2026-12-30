import type { IconName } from "@/lib/brand-icons";
import { DOCS } from "@/lib/integrations";

export const HOSTED_BOX_IDS = ["upstash", "instabox"] as const;

export type HostedBoxId = (typeof HOSTED_BOX_IDS)[number];

interface HostedBox {
  readonly command: string;
  readonly doc: string;
  /** Its own mark, where the page has one. */
  readonly icon?: IconName;
  readonly name: string;
  readonly steps: string;
}

/** The hosted boxes devbox has a start script for, with the command docs/hosted-boxes.md gives for each. */
export const HOSTED_BOXES: Readonly<Record<HostedBoxId, HostedBox>> = {
  instabox: {
    command:
      "git -C ~/devbox pull -q --ff-only 2>/dev/null || git clone -q https://github.com/PunGrumpy/devbox ~/devbox; sh ~/devbox/scripts/instabox-setup.sh",
    doc: `${DOCS}/hosted-boxes.md#instabox`,
    name: "instabox",
    steps:
      "Create a machine with T3 Code turned on, then run this on it. It asks which agents to install. Run it again to update.",
  },
  upstash: {
    command:
      "d=/workspace/home/devbox; git -C $d pull -q --ff-only 2>/dev/null || git clone -q https://github.com/PunGrumpy/devbox $d; sh $d/scripts/upstash-start.sh",
    doc: `${DOCS}/hosted-boxes.md#upstash-box`,
    icon: "upstash",
    name: "Upstash Box",
    steps:
      "Paste this in the Upstash Console, under Settings → Init Command. The box gets T3 Code and no agent: run devbox up --agents claude,codex on it for those two, or name others.",
  },
};
