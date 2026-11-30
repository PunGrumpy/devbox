import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Settings } from "@/components/settings";
import { spokeCommand } from "@/lib/actions";
import type { Machine } from "@/lib/machines";

const KEY = "-pub-key-123";

const waiting: Machine = {
  here: false,
  kind: "computer",
  name: "edge-7",
  spoke: null,
  state: "online",
  t3: null,
  tailscale: {
    dns: "edge-7.tail1234.ts.net",
    ip: "tailscale-ip-21",
    lastSeen: null,
    online: true,
    os: "linux",
  },
  tunnel: null,
  vitals: null,
};

const page = (enroll: boolean, hubKey: string | null = KEY) =>
  renderToStaticMarkup(
    <Settings
      cloudflare={null}
      enroll={enroll}
      hubKey={hubKey}
      machines={[waiting]}
    />
  );

describe("Add a machine", () => {
  test("a hub on Cloudflare offers a join command for a name, with the first machine waiting filled in", () => {
    const html = page(true);

    expect(html).toContain("Make a command");
    expect(html).toContain('value="edge-7"');
    expect(html).not.toContain("--host");
  });

  test("a hub on a machine shows each waiting machine's spoke command, and no join form", () => {
    const html = page(false);

    for (const word of spokeCommand("tailscale-ip-21", KEY).split(" ")) {
      expect(html).toContain(`>${word}<`);
    }

    expect(html).not.toContain("Make a command");
  });

  test("a hub on Cloudflare with no key says which secret to set", () => {
    const html = page(true, null);

    expect(html).toContain("HUB_KEY");
    expect(html).not.toContain("Make a command");
  });
});
