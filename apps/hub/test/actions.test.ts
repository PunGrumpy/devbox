import { describe, expect, test } from "bun:test";

import {
  canPair,
  canPublish,
  canUnpublish,
  connectedSentence,
  describeActionReply,
  eligibleActions,
  HUB_ACTIONS,
  PAIR_TTL_MS,
  requestAction,
  requestApply,
  requestConnect,
  requestEnroll,
  tunnelHostname,
  withoutSpoke,
} from "@/lib/actions";
import type { FetchLike } from "@/lib/auth";
import { trustCommand } from "@/lib/commands";
import type { Cloudflare, Machine } from "@/lib/machines";
import { refsOf } from "@/lib/skills";
import { needsUpdate } from "@/lib/version";
import { NOT_ANSWERING } from "@/lib/wait";

import { machine } from "./support/machine";

const CLOUDFLARE: Cloudflare = { kind: "token", zone: "example.com" };

const base: Machine = machine("edge-7", {
  kind: "computer",
  t3: {
    environmentId: "id",
    label: "edge-7",
    latencyMs: 18,
    link: null,
    url: "https://edge-7.example.com",
    version: "0.1.13",
  },
});

const machineWith = (over: Partial<Machine>) => ({ ...base, ...over });

const SAMPLE_LINK = "https://edge-7.example.com/pair?token=sample-pair-secret";
const PUBLIC_URL = "https://t3-edge-7.example.com";

const on = (version: string) =>
  machineWith({
    t3: {
      environmentId: "id",
      label: "edge-7",
      latencyMs: 18,
      link: null,
      url: null,
      version,
    },
  });

const host = (ops: readonly string[]) => ({
  disks: [],
  ops: [...ops],
  ports: [],
  processes: [],
  receivedAt: "2026-12-09T10:00:00.000Z",
  root: true,
  services: [],
  swap: null,
  updates: null,
});

describe("needsUpdate", () => {
  test("is true only when the latest is a higher version than the machine's", () => {
    expect(needsUpdate(on("0.9.2"), "0.9.4")).toBe(true);
    expect(needsUpdate(on("0.9.4"), "0.9.4")).toBe(false);
    expect(needsUpdate(on("0.10.0"), "0.9.4")).toBe(false);
    expect(needsUpdate(on("0.9.4"), "0.10.0")).toBe(true);
  });

  test("reads a leading v as the same version", () => {
    expect(needsUpdate(on("v0.9.4"), "0.9.4")).toBe(false);
    expect(needsUpdate(on("v0.9.2"), "0.9.4")).toBe(true);
  });

  test("orders nightly builds by their date, and a release after its nightlies", () => {
    expect(
      needsUpdate(
        on("0.1.14-nightly.20261201.5580"),
        "0.1.14-nightly.20261202.5597"
      )
    ).toBe(true);
    expect(
      needsUpdate(
        on("0.1.14-nightly.20261202.5597"),
        "0.1.14-nightly.20261202.5597"
      )
    ).toBe(false);
    expect(needsUpdate(on("0.1.13"), "0.1.14-nightly.20261202.5597")).toBe(
      true
    );
    expect(needsUpdate(on("0.1.14"), "0.1.14-nightly.20261202.5597")).toBe(
      false
    );
  });

  test("raises nothing for a version it cannot read", () => {
    expect(needsUpdate(on("dev"), "0.9.4")).toBe(false);
    expect(needsUpdate(on("0.9.2"), "latest")).toBe(false);
    expect(needsUpdate(on(""), "0.9.4")).toBe(false);
  });

  test("is true only when both versions are known and differ", () => {
    expect(needsUpdate(base, "0.1.14")).toBe(true);
    expect(needsUpdate(base, "0.1.13")).toBe(false);
    expect(needsUpdate(base, null)).toBe(false);
    expect(
      needsUpdate(
        machineWith({
          t3: {
            environmentId: "id",
            label: "edge-7",
            latencyMs: null,
            link: null,
            url: null,
            version: null,
          },
        }),
        "0.1.14"
      )
    ).toBe(false);
    expect(
      needsUpdate(machineWith({ state: "online", t3: null }), "0.1.14")
    ).toBe(false);
  });
});

describe("trustCommand", () => {
  test("puts the hub key into the spoke trust command, even one that starts with a dash", () => {
    expect(trustCommand("-pub-key-123")).toBe(
      "devbox up --spoke --trust=-pub-key-123"
    );
  });
});

describe("tunnelHostname", () => {
  test("lowercases the machine name and replaces characters outside a-z0-9 with hyphens", () => {
    expect(tunnelHostname("edge-7", "example.com")).toBe(
      "t3-edge-7.example.com"
    );
    expect(tunnelHostname("My_Box 01", "example.com")).toBe(
      "t3-my-box-01.example.com"
    );
  });
});

describe("action eligibility", () => {
  test("canPair is true only when spoke is trusted and T3 Code answers", () => {
    expect(canPair(base)).toBe(true);
    expect(canPair(machineWith({ spoke: "untrusted" }))).toBe(false);
    expect(canPair(machineWith({ spoke: null }))).toBe(false);
    expect(canPair(machineWith({ t3: null }))).toBe(false);
    expect(canPair(machineWith({ state: "offline" }))).toBe(false);
  });

  test("canPublish takes the names whose public address the hub can make, and no other", () => {
    for (let length = 1; length <= 80; length += 1) {
      const name = "a".repeat(length);

      expect([length, canPublish(machineWith({ name }), CLOUDFLARE)]).toEqual([
        length,
        `t3-${name}`.length <= 63,
      ]);
    }

    expect(canPublish(machineWith({ name: "Edge 7_b" }), CLOUDFLARE)).toBe(
      true
    );
    expect(canPublish(machineWith({ name: "edge-" }), CLOUDFLARE)).toBe(false);
  });

  test("publish and unpublish require cloudflare and a trusted spoke", () => {
    expect(canPublish(base, CLOUDFLARE)).toBe(true);
    expect(canUnpublish(base, CLOUDFLARE)).toBe(false);

    expect(canPublish(base, null)).toBe(false);
    expect(canUnpublish(base, null)).toBe(false);

    const published = machineWith({ tunnel: { url: PUBLIC_URL } });
    expect(canPublish(published, CLOUDFLARE)).toBe(false);
    expect(canUnpublish(published, CLOUDFLARE)).toBe(true);
    expect(canUnpublish(published, null)).toBe(false);

    expect(canPublish(machineWith({ spoke: "untrusted" }), CLOUDFLARE)).toBe(
      false
    );
    expect(canPublish(machineWith({ spoke: null }), CLOUDFLARE)).toBe(false);
    expect(
      canUnpublish(
        machineWith({ spoke: "untrusted", tunnel: { url: PUBLIC_URL } }),
        CLOUDFLARE
      )
    ).toBe(false);
  });

  test("a public machine that does not take the hub's requests can be unpublished at Cloudflare alone", () => {
    for (const spoke of ["untrusted", null] as const) {
      const shown = machineWith({ spoke, tunnel: { url: PUBLIC_URL } });

      expect(eligibleActions(shown, null, CLOUDFLARE)).toContain("take-down");
      expect(eligibleActions(machineWith({ spoke }), null, CLOUDFLARE)).toEqual(
        []
      );
    }

    expect(
      eligibleActions(
        machineWith({ tunnel: { url: PUBLIC_URL } }),
        null,
        CLOUDFLARE
      )
    ).not.toContain("take-down");
  });

  test("eligibleActions offers nothing that starts a run while the machine has one going or sets itself up", () => {
    const going = {
      endedAt: null,
      id: "20261202T095900000Z-aaa",
      startedAt: "2026-12-02T09:59:00Z",
      status: "running",
      tail: [],
      what: "update",
    };

    expect(
      eligibleActions(machineWith({ runs: [going] }), "0.1.14", CLOUDFLARE)
    ).toEqual(["pair"]);
    expect(
      eligibleActions(
        machineWith({ runs: [{ ...going, what: "apply" }] }),
        "0.1.14",
        CLOUDFLARE
      )
    ).toEqual(["pair"]);
    expect(
      eligibleActions(
        machineWith({ settingUp: true, tunnel: { url: PUBLIC_URL } }),
        "0.1.14",
        CLOUDFLARE
      )
    ).toEqual(["pair"]);
    expect(
      eligibleActions(
        machineWith({ runs: [{ ...going, status: "ok" }] }),
        "0.1.14",
        CLOUDFLARE
      )
    ).toEqual(["update", "pair", "publish"]);
  });

  test("eligibleActions lists quiet actions in display order", () => {
    expect(eligibleActions(base, "0.1.14", CLOUDFLARE)).toEqual([
      "update",
      "pair",
      "publish",
    ]);
    expect(
      eligibleActions(
        machineWith({ tunnel: { url: PUBLIC_URL } }),
        "0.1.14",
        CLOUDFLARE
      )
    ).toEqual(["update", "pair", "unpublish"]);
    expect(eligibleActions(base, "0.1.14", null)).toEqual(["update", "pair"]);
  });

  test("eligibleActions offers none that the person's role may not ask for", () => {
    expect(
      (["viewer", "member", "owner"] as const).map((role) =>
        eligibleActions(
          machineWith({ host: host(["reboot"]), role }),
          "0.1.14",
          CLOUDFLARE
        )
      )
    ).toEqual([[], [], ["update", "pair", "publish", "reboot"]]);
  });

  test("eligibleActions offers Reboot only where the machine's devboxd allows it and the machine is online", () => {
    expect(
      eligibleActions(machineWith({ host: host(["reboot"]) }), null, null)
    ).toEqual(["pair", "reboot"]);
    expect(
      eligibleActions(machineWith({ host: host(["journal"]) }), null, null)
    ).toEqual(["pair"]);
    expect(
      eligibleActions(
        machineWith({ host: host(["reboot"]), state: "offline" }),
        null,
        null
      )
    ).toEqual([]);
  });
});

describe("a root op the hub refused", () => {
  test("shows the reason the hub gave, for a reboot and for security updates", () => {
    const why =
      "edge-7 does not allow rebooting, so nothing was done. Root on edge-7 can allow it: docs/daemon.md and the page of edge-7 on this hub say how.";

    expect(
      describeActionReply("reboot", "edge-7", 403, { error: why })
    ).toEqual({
      message: why,
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(
      describeActionReply("updates", "edge-7", 409, {
        error:
          "edge-7 is already installing security updates. The journal of devbox-updates.service on it shows how they go",
      }).message
    ).toBe(
      "edge-7 is already installing security updates. The journal of devbox-updates.service on it shows how they go."
    );
  });

  test("says plainly what did not happen when the hub gave no reason", () => {
    expect(describeActionReply("reboot", "edge-7", 502).message).toBe(
      "edge-7 did not take the reboot."
    );
    expect(describeActionReply("updates", "edge-7", 500).message).toBe(
      "edge-7 did not start its security updates."
    );
  });

  test("says what was set going when the machine took it", () => {
    expect(describeActionReply("reboot", "edge-7", 202)).toMatchObject({
      message:
        "edge-7 reboots in a moment. It shows as offline here until it starts again.",
      ok: true,
    });
    expect(describeActionReply("updates", "edge-7", 202).ok).toBe(true);
  });

  test("asks before a reboot with the machine's name", () => {
    expect(HUB_ACTIONS.reboot.confirm("edge-7")).toBe(
      "Reboot edge-7? Every program on it stops, agent sessions included, and it is offline until it starts again."
    );
  });
});

describe("confirmation sentences", () => {
  test("match the contract word for word", () => {
    expect(HUB_ACTIONS.update.confirm("edge-7")).toBe(
      "This restarts T3 Code on edge-7 and stops the agents running there."
    );
    expect(HUB_ACTIONS.pair.confirm).toBeNull();
    expect(HUB_ACTIONS.publish.confirm("edge-7", "example.com")).toBe(
      "This puts T3 Code on edge-7 on the internet at t3-edge-7.example.com. Its sign-in page becomes public."
    );
    expect(HUB_ACTIONS.unpublish.confirm("edge-7")).toBe(
      "This takes edge-7 off the internet. Devices paired through that address stop working."
    );
  });
});

test("pairing links expire after 15 minutes", () => {
  expect(PAIR_TTL_MS).toBe(15 * 60 * 1000);
});

describe("describeActionReply for update", () => {
  test("200 and 202 tell the user the machine was asked to update", () => {
    const expected = {
      message:
        "Asked edge-7 to update. Its version changes here within a few minutes.",
      ok: true,
      run: null,
      signedOut: false,
      url: null,
    };

    expect(describeActionReply("update", "edge-7", 200)).toEqual(expected);
    expect(describeActionReply("update", "edge-7", 202)).toEqual(expected);
  });

  test("401, 403, 404, 409, 502, null and 500 read as sentences", () => {
    expect(describeActionReply("update", "edge-7", 401)).toEqual({
      message: "Your session ended. Sign in again.",
      ok: false,
      run: null,
      signedOut: true,
      url: null,
    });
    expect(describeActionReply("update", "edge-7", 403)).toEqual({
      message: "The hub refused the update request.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("update", "edge-7", 404)).toEqual({
      message:
        "The hub no longer lists edge-7. It was removed, or has not reported since the hub started.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("update", "edge-7", 409)).toEqual({
      message: "edge-7 is not ready to take an update from this hub.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("update", "edge-7", 502)).toEqual({
      message: "edge-7 refused the update or did not answer.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("update", "edge-7", null)).toEqual({
      message: NOT_ANSWERING,
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("update", "edge-7", 500)).toEqual({
      message:
        "The hub did not give an answer this page can read, and edge-7 may have acted on the request. Activity on its page shows whether a run started.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
  });
});

describe("describeActionReply for pair", () => {
  test("200 with a valid link returns the link without printing it in the message", () => {
    const outcome = describeActionReply("pair", "edge-7", 200, {
      url: SAMPLE_LINK,
    });

    expect(outcome).toEqual({
      message: "Pairing link, good for 15 minutes.",
      ok: true,
      run: null,
      signedOut: false,
      url: SAMPLE_LINK,
    });
    expect(outcome.message.includes(SAMPLE_LINK)).toBe(false);
  });

  test("200 without a usable http or https link fails cleanly", () => {
    expect(describeActionReply("pair", "edge-7", 200, { url: null })).toEqual({
      message: "The hub answered without a pairing link.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(
      describeActionReply("pair", "edge-7", 200, {
        url: "ftp://edge-7.example.com",
      })
    ).toEqual({
      message: "The hub answered without a pairing link.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
  });

  test("401, 403, 404, 409, 502, null and 500 read as sentences", () => {
    expect(describeActionReply("pair", "edge-7", 401)).toEqual({
      message: "Your session ended. Sign in again.",
      ok: false,
      run: null,
      signedOut: true,
      url: null,
    });
    expect(describeActionReply("pair", "edge-7", 403)).toEqual({
      message: "The hub refused the pairing request.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("pair", "edge-7", 404)).toEqual({
      message:
        "The hub no longer lists edge-7. It was removed, or has not reported since the hub started.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("pair", "edge-7", 409)).toEqual({
      message: "edge-7 does not trust this hub for pairing.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("pair", "edge-7", 502)).toEqual({
      message: "edge-7 refused the pairing request or did not answer.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("pair", "edge-7", null)).toEqual({
      message: NOT_ANSWERING,
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("pair", "edge-7", 500)).toEqual({
      message: "The hub did not give an answer this page can read. Try again.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
  });
});

describe("describeActionReply for publish", () => {
  test("202 tells the user the public address and that it can take a minute", () => {
    expect(
      describeActionReply("publish", "edge-7", 202, { url: PUBLIC_URL })
    ).toEqual({
      message:
        "Asked edge-7 to go public at https://t3-edge-7.example.com. It can take a minute.",
      ok: true,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("publish", "edge-7", 202)).toEqual({
      message: "Asked edge-7 to go public. It can take a minute.",
      ok: true,
      run: null,
      signedOut: false,
      url: null,
    });
  });

  test("401, 403, 404, 409, null and 500 read as sentences", () => {
    expect(describeActionReply("publish", "edge-7", 401)).toEqual({
      message: "Your session ended. Sign in again.",
      ok: false,
      run: null,
      signedOut: true,
      url: null,
    });
    expect(describeActionReply("publish", "edge-7", 403)).toEqual({
      message: "The hub refused the publish request.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("publish", "edge-7", 404)).toEqual({
      message:
        "The hub no longer lists edge-7. It was removed, or has not reported since the hub started.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("publish", "edge-7", 409)).toEqual({
      message: "edge-7 is not ready to be published from this hub.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("publish", "edge-7", null)).toEqual({
      message: NOT_ANSWERING,
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("publish", "edge-7", 500)).toEqual({
      message:
        "The hub did not give an answer this page can read, and edge-7 may have acted on the request. Activity on its page shows whether a run started.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
  });

  test("502 names the step the hub reported, or falls back cleanly", () => {
    expect(
      describeActionReply("publish", "edge-7", 502, { step: "WAF rule" })
    ).toEqual({
      message: "Publishing edge-7 failed at WAF rule.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(
      describeActionReply("publish", "edge-7", 502, {
        error: "Could not create the CNAME record.",
      })
    ).toEqual({
      message: "Could not create the CNAME record.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(
      describeActionReply("publish", "edge-7", 502, { error: "ingress" })
    ).toEqual({
      message: "Publishing edge-7 failed at ingress.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("publish", "edge-7", 502)).toEqual({
      message:
        "Could not publish edge-7. Cloudflare or the machine did not answer.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
  });
});

describe("describeActionReply for unpublish", () => {
  test("204 tells the user the machine was asked to leave the internet", () => {
    expect(describeActionReply("unpublish", "edge-7", 204)).toEqual({
      message: "Asked edge-7 to leave the internet.",
      ok: true,
      run: null,
      signedOut: false,
      url: null,
    });
  });

  test("401, 403, 404, 409, 502, null and 500 read as sentences", () => {
    expect(describeActionReply("unpublish", "edge-7", 401)).toEqual({
      message: "Your session ended. Sign in again.",
      ok: false,
      run: null,
      signedOut: true,
      url: null,
    });
    expect(describeActionReply("unpublish", "edge-7", 403)).toEqual({
      message: "The hub refused the unpublish request.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("unpublish", "edge-7", 404)).toEqual({
      message:
        "The hub no longer lists edge-7. It was removed, or has not reported since the hub started.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("unpublish", "edge-7", 409)).toEqual({
      message: "edge-7 is not ready to be unpublished from this hub.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(
      describeActionReply("unpublish", "edge-7", 502, { step: "CNAME record" })
    ).toEqual({
      message: "Unpublishing edge-7 failed at CNAME record.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("unpublish", "edge-7", 502)).toEqual({
      message:
        "Could not unpublish edge-7. Cloudflare or the machine did not answer.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("unpublish", "edge-7", null)).toEqual({
      message: NOT_ANSWERING,
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
    expect(describeActionReply("unpublish", "edge-7", 500)).toEqual({
      message:
        "The hub did not give an answer this page can read, and edge-7 may have acted on the request. Activity on its page shows whether a run started.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
  });
});

describe("when the hub says why it did not publish or unpublish", () => {
  test("a 409 shows the reason, which names what to do", () => {
    const error =
      "Edge.7 and edge-7 would share t3-edge-7.example.com. Rename one of them.";

    expect(
      describeActionReply("publish", "Edge.7", 409, { error }).message
    ).toBe(error);
    expect(
      describeActionReply("unpublish", "Edge.7", 409, { error }).message
    ).toBe(error);
  });

  test("a 502 shows what Cloudflare or the machine said, not only the step", () => {
    const step = "hand the tunnel to the machine";
    const error = `Publishing edge-7 stopped when devbox tried to ${step}: edge-7 did not answer, so it may be public at https://t3-edge-7.example.com. Unpublish it if it should not be`;

    expect(
      describeActionReply("publish", "edge-7", 502, { error, step }).message
    ).toBe(`${error}.`);
  });
});

const NOT_YOURS =
  "This takes the role of owner, and yours is member. An owner of this hub can change it.";

describe("when a role changed while the page was open", () => {
  test.each([
    "apply",
    "connect",
    "disconnect",
    "forget",
    "pair",
    "publish",
    "reboot",
    "remove",
    "take-down",
    "unpublish",
    "update",
    "updates",
  ] as const)("a 403 to %s shows the hub's own sentence", (action) => {
    expect(
      describeActionReply(action, "edge-7", 403, { error: NOT_YOURS })
    ).toMatchObject({ message: NOT_YOURS, ok: false });
  });
});

const failingRequest: FetchLike = () => {
  throw new Error("offline");
};

const malformedPair: FetchLike = () =>
  new Response("not-json", { status: 200 });

const publishStepFailure: FetchLike = () =>
  Response.json({ step: "creating the tunnel" }, { status: 502 });

describe("requestAction", () => {
  test("posts update to /api/machines/<name>/update using the cookie", async () => {
    let seenUrl = "";
    let seenInit: RequestInit | undefined;

    const fakeRequest: FetchLike = (url, init) => {
      seenUrl = url;
      seenInit = init;

      return Response.json(
        { asked: true, run: "20261202T102000000Z-new000" },
        { status: 202 }
      );
    };

    const result = await requestAction("update", "edge-7", fakeRequest);

    expect(seenUrl).toBe("/api/machines/edge-7/update");
    expect(seenInit?.method).toBe("POST");
    expect(seenInit?.cache).toBe("no-store");
    expect(new Headers(seenInit?.headers).get("authorization")).toBeNull();
    expect(result.ok).toBe(true);
    expect(result.run).toBe("20261202T102000000Z-new000");
  });

  test("an older spoke's accepted update has no run id", async () => {
    const result = await requestAction("update", "edge-7", () =>
      Response.json({ asked: true }, { status: 202 })
    );

    expect(result.ok).toBe(true);
    expect(result.run).toBeNull();
  });

  test("posts pair to /api/machines/<name>/pair and returns the link", async () => {
    let seenUrl = "";
    let seenInit: RequestInit | undefined;

    const fakeRequest: FetchLike = (url, init) => {
      seenUrl = url;
      seenInit = init;

      return Response.json(
        { url: SAMPLE_LINK },
        { headers: { "cache-control": "no-store" }, status: 200 }
      );
    };

    const result = await requestAction("pair", "edge-7", fakeRequest);

    expect(seenUrl).toBe("/api/machines/edge-7/pair");
    expect(seenInit?.method).toBe("POST");
    expect(seenInit?.cache).toBe("no-store");
    expect(new Headers(seenInit?.headers).get("authorization")).toBeNull();
    expect(result).toEqual({
      message: "Pairing link, good for 15 minutes.",
      ok: true,
      run: null,
      signedOut: false,
      url: SAMPLE_LINK,
    });
  });

  test("handles a 200 pair reply with malformed JSON", async () => {
    expect(await requestAction("pair", "edge-7", malformedPair)).toEqual(
      describeActionReply("pair", "edge-7", 200)
    );
  });

  test("posts publish to /api/machines/<name>/tunnel and reads the public url", async () => {
    let seenUrl = "";
    let seenInit: RequestInit | undefined;

    const fakeRequest: FetchLike = (url, init) => {
      seenUrl = url;
      seenInit = init;

      return Response.json({ url: PUBLIC_URL }, { status: 202 });
    };

    const result = await requestAction("publish", "edge-7", fakeRequest);

    expect(seenUrl).toBe("/api/machines/edge-7/tunnel");
    expect(seenInit?.method).toBe("POST");
    expect(seenInit?.cache).toBe("no-store");
    expect(new Headers(seenInit?.headers).get("authorization")).toBeNull();
    expect(result).toEqual({
      message:
        "Asked edge-7 to go public at https://t3-edge-7.example.com. It can take a minute.",
      ok: true,
      run: null,
      signedOut: false,
      url: null,
    });
  });

  test("reads the failing step from a 502 publish reply", async () => {
    expect(
      await requestAction("publish", "edge-7", publishStepFailure)
    ).toEqual({
      message: "Publishing edge-7 failed at creating the tunnel.",
      ok: false,
      run: null,
      signedOut: false,
      url: null,
    });
  });

  test("sends DELETE to /api/machines/<name>/tunnel on unpublish", async () => {
    let seenUrl = "";
    let seenInit: RequestInit | undefined;

    const fakeRequest: FetchLike = (url, init) => {
      seenUrl = url;
      seenInit = init;

      return new Response(null, { status: 204 });
    };

    const result = await requestAction("unpublish", "edge-7", fakeRequest);

    expect(seenUrl).toBe("/api/machines/edge-7/tunnel");
    expect(seenInit?.method).toBe("DELETE");
    expect(seenInit?.cache).toBe("no-store");
    expect(new Headers(seenInit?.headers).get("authorization")).toBeNull();
    expect(result).toEqual({
      message: "Asked edge-7 to leave the internet.",
      ok: true,
      run: null,
      signedOut: false,
      url: null,
    });
  });

  test("turns a rejected fetch into a network failure outcome", async () => {
    expect(await requestAction("publish", "edge-7", failingRequest)).toEqual(
      describeActionReply("publish", "edge-7", null)
    );
    expect(await requestAction("unpublish", "edge-7", failingRequest)).toEqual(
      describeActionReply("unpublish", "edge-7", null)
    );
  });
});

const outcome = (message: string, ok = false) => ({
  message,
  ok,
  run: null,
  signedOut: false,
  url: null,
});

const ACCOUNTS = [
  { id: "acc-1", name: "Owner's account" },
  { id: "acc-2", name: "Work" },
];

const ZONES = [
  { id: "zone-1", name: "example.com" },
  { id: "zone-2", name: "example.org" },
];

const madeUpToken = () => ["made", "up", "cloudflare", "token", "42"].join("-");

describe("withoutSpoke", () => {
  const tailnet = {
    dns: "edge-7.example.com",
    ip: "tailscale-ip-21",
    lastSeen: null,
    online: true,
    os: "linux",
  };

  test("lists machines online on the tailnet with no spoke, and no other", () => {
    expect(
      withoutSpoke([
        machineWith({ spoke: null, tailscale: tailnet }),
        machineWith({ name: "edge-8", spoke: "untrusted", tailscale: tailnet }),
        machineWith({ name: "edge-9", spoke: "trusted", tailscale: tailnet }),
        machineWith({
          name: "edge-10",
          spoke: null,
          tailscale: { ...tailnet, online: false },
        }),
        machineWith({ name: "edge-11", spoke: null, tailscale: null }),
        machineWith({
          kind: "windows",
          name: "desk",
          spoke: null,
          tailscale: { ...tailnet, os: "windows" },
        }),
        machineWith({
          name: "edge-12",
          spoke: null,
          tailscale: { ...tailnet, ip: "" },
        }),
      ])
    ).toEqual([{ ip: "tailscale-ip-21", name: "edge-7" }]);
  });
});

describe("connectedSentence", () => {
  test("says the zone and how the hub signs in", () => {
    expect(connectedSentence(CLOUDFLARE)).toBe(
      "Connected to example.com with an API token."
    );
    expect(connectedSentence({ kind: "oauth", zone: "example.com" })).toBe(
      "Connected to example.com through OAuth."
    );
  });
});

describe("describeActionReply for connect", () => {
  test("200 says where the hub is connected", () => {
    expect(
      describeActionReply("connect", "", 200, {
        kind: "token",
        zone: "example.com",
      })
    ).toEqual(outcome("Connected to example.com with an API token.", true));
    expect(describeActionReply("connect", "", 200)).toEqual(
      outcome("Connected to Cloudflare.", true)
    );
  });

  test("400: the token does not look like one, with the hub's reason", () => {
    expect(
      describeActionReply("connect", "", 400, {
        error: "A token has no spaces",
      })
    ).toEqual(
      outcome(
        "That does not look like a Cloudflare API token. A token has no spaces."
      )
    );
    expect(describeActionReply("connect", "", 400)).toEqual(
      outcome(
        "That does not look like a Cloudflare API token. Copy it from Cloudflare again."
      )
    );
  });

  test("401: the session ended", () => {
    expect(describeActionReply("connect", "", 401)).toEqual({
      ...outcome("Your session ended. Sign in again."),
      signedOut: true,
    });
  });

  test("403: the hub refused", () => {
    expect(describeActionReply("connect", "", 403)).toEqual(
      outcome("The hub refused the request.")
    );
  });

  test("404: the hub is older than the page", () => {
    expect(describeActionReply("connect", "", 404)).toEqual(
      outcome(
        "This hub is too old to do that from the page. Run devbox update where the hub runs, or deploy it again if it runs on Cloudflare."
      )
    );
  });

  test("409 with accounts or zones offers them as the choice to make", () => {
    expect(
      describeActionReply("connect", "", 409, { accounts: ACCOUNTS })
    ).toEqual({
      ...outcome(
        "The token sees more than one account. Pick one, then paste the token again."
      ),
      choices: { options: ACCOUNTS, what: "account" },
    });
    expect(describeActionReply("connect", "", 409, { zones: ZONES })).toEqual({
      ...outcome(
        "The token sees more than one zone. Pick one, then paste the token again."
      ),
      choices: { options: ZONES, what: "zone" },
    });
  });

  test("409 with no choices says what the hub said", () => {
    expect(
      describeActionReply("connect", "", 409, {
        error:
          "The token sees no zone. Give it access to the zone that holds your domain.",
      })
    ).toEqual(
      outcome(
        "The token sees no zone. Give it access to the zone that holds your domain."
      )
    );
    expect(describeActionReply("connect", "", 409)).toEqual(
      outcome("The token does not see one zone to use.")
    );
  });

  test("413: longer than a token", () => {
    expect(describeActionReply("connect", "", 413)).toEqual(
      outcome("That is longer than a Cloudflare API token.")
    );
  });

  test("502 says what Cloudflare said", () => {
    expect(
      describeActionReply("connect", "", 502, {
        error:
          "Cloudflare refused to list the accounts this token sees: Invalid API Token <token>",
      })
    ).toEqual(
      outcome(
        "Cloudflare refused to list the accounts this token sees: Invalid API Token <token>."
      )
    );
    expect(describeActionReply("connect", "", 502)).toEqual(
      outcome("Cloudflare did not accept the token.")
    );
  });

  test("no answer and any other status", () => {
    expect(describeActionReply("connect", "", null)).toEqual(
      outcome(NOT_ANSWERING)
    );
    expect(describeActionReply("connect", "", 500)).toEqual(
      outcome(
        "The hub did not give an answer this page can read, and it may have saved the token. Try again to make sure."
      )
    );
  });
});

describe("describeActionReply for disconnect", () => {
  test("asks first, in the contract's words", () => {
    expect(HUB_ACTIONS.disconnect.confirm()).toBe(
      "Machines that are public stay public, but the hub can no longer publish or unpublish."
    );
  });

  test("204 says the hub forgot its login", () => {
    expect(describeActionReply("disconnect", "", 204)).toEqual(
      outcome("The hub forgot its Cloudflare login.", true)
    );
  });

  test("401, 403, 404, null and 500 read as sentences", () => {
    expect(describeActionReply("disconnect", "", 401)).toEqual({
      ...outcome("Your session ended. Sign in again."),
      signedOut: true,
    });
    expect(describeActionReply("disconnect", "", 403)).toEqual(
      outcome("The hub refused the request.")
    );
    expect(describeActionReply("disconnect", "", 404)).toEqual(
      outcome(
        "This hub is too old to do that from the page. Run devbox update where the hub runs, or deploy it again if it runs on Cloudflare."
      )
    );
    expect(describeActionReply("disconnect", "", null)).toEqual(
      outcome(NOT_ANSWERING)
    );
    expect(describeActionReply("disconnect", "", 500)).toEqual(
      outcome(
        "The hub did not give an answer this page can read, and it may have forgotten its Cloudflare login. Try again to make sure."
      )
    );
  });
});

const recorder = (response: () => Response) => {
  const seen: { init?: RequestInit; url: string }[] = [];

  const request: FetchLike = (url, init) => {
    seen.push({ init, url });

    return response();
  };

  return { request, seen };
};

describe("requestConnect and the disconnect request", () => {
  test("connect sends PUT /api/cloudflare with the token and the picks as JSON", async () => {
    const token = madeUpToken();

    const { request, seen } = recorder(() =>
      Response.json({ zones: ZONES }, { status: 409 })
    );

    const result = await requestConnect({ account: "acc-1", token }, request);
    const [sent] = seen;

    expect(sent?.url).toBe("/api/cloudflare");
    expect(sent?.init?.method).toBe("PUT");
    expect(sent?.init?.cache).toBe("no-store");
    expect(new Headers(sent?.init?.headers).get("content-type")).toBe(
      "application/json"
    );
    expect(
      await new Request(
        "https://hub.example.com/api/cloudflare",
        sent?.init
      ).json()
    ).toEqual({ account: "acc-1", token });
    expect(result.choices).toEqual({ options: ZONES, what: "zone" });
    expect(JSON.stringify(result)).not.toContain(token);
  });

  test("disconnect sends DELETE /api/cloudflare with no body", async () => {
    const { request, seen } = recorder(
      () => new Response(null, { status: 204 })
    );

    const result = await requestAction("disconnect", "", request);

    expect(
      seen.map(({ init, url }) => [url, init?.method, init?.body])
    ).toEqual([["/api/cloudflare", "DELETE", undefined]]);
    expect(result).toEqual(
      outcome("The hub forgot its Cloudflare login.", true)
    );
  });

  test("a rejected fetch reads as the hub not answering", async () => {
    expect(
      await requestConnect({ token: madeUpToken() }, failingRequest)
    ).toEqual(outcome(NOT_ANSWERING));
  });
});

describe("requestApply", () => {
  test("sends POST /api/machines/<name>/apply with exactly the ticked ids as JSON", async () => {
    const { request, seen } = recorder(() =>
      Response.json({ asked: true }, { status: 202 })
    );

    const result = await requestApply(
      "edge-7",
      { agents: ["claude"], apps: ["herdr"], tools: [], skills: [] },
      request
    );

    const [sent] = seen;

    expect(sent?.url).toBe("/api/machines/edge-7/apply");
    expect(sent?.init?.method).toBe("POST");
    expect(new Headers(sent?.init?.headers).get("content-type")).toBe(
      "application/json"
    );
    expect(
      await new Request("https://hub.example.com/apply", sent?.init).json()
    ).toEqual({ agents: ["claude"], apps: ["herdr"], tools: [], skills: [] });
    expect(result).toEqual(
      outcome(
        "edge-7 is setting itself up. The boxes here follow within about a minute.",
        true
      )
    );
  });

  test("sends the ticked skills with them, when there are skills to send", async () => {
    const { request, seen } = recorder(() =>
      Response.json({ asked: true }, { status: 202 })
    );

    await requestApply(
      "edge-7",
      {
        agents: [],
        apps: ["t3"],
        tools: [],
        skills: refsOf(["vercel/turborepo", "acme/skills@grill-me"]),
      },
      request
    );

    const [sent] = seen;

    expect(
      await new Request("https://hub.example.com/apply", sent?.init).json()
    ).toEqual({
      agents: [],
      apps: ["t3"],
      tools: [],
      skills: ["vercel/turborepo", "acme/skills@grill-me"],
    });
  });

  test("keeps the run id from the hub's accepted reply", async () => {
    const result = await requestApply(
      "edge-7",
      { agents: ["claude"], apps: ["herdr"], tools: [], skills: [] },
      () =>
        Response.json(
          { asked: true, run: "20261202T102000000Z-new000" },
          { status: 202 }
        )
    );

    expect(result.run).toBe("20261202T102000000Z-new000");
  });

  test("a machine on an older devbox says to update it, in the hub's words", () => {
    expect(
      describeActionReply("apply", "edge-7", 409, {
        error: "edge-7 runs an older devbox. Update it, then try again.",
      })
    ).toEqual(
      outcome("edge-7 runs an older devbox. Update it, then try again.")
    );
  });

  test("says what went wrong for each refusal", () => {
    expect(
      [400, 403, 409, 413, 502].map(
        (status) => describeActionReply("apply", "edge-7", status).message
      )
    ).toEqual([
      "The hub did not accept those choices.",
      "The hub refused the change.",
      "edge-7 is not ready to take a change from this hub.",
      "The hub did not accept those choices.",
      "edge-7 refused the change or did not answer.",
    ]);
    expect(describeActionReply("apply", "edge-7", 401)).toEqual({
      ...outcome("Your session ended. Sign in again."),
      signedOut: true,
    });
  });
});

const CODE = "made-up-join-code";

describe("requestEnroll", () => {
  test("asks POST /api/enroll for the name and gives the code and its expiry", async () => {
    const expiresAt = "2026-11-30T12:10:30.000Z";

    const { request, seen } = recorder(() =>
      Response.json({ expiresAt, code: CODE, name: "edge-7" }, { status: 201 })
    );

    const result = await requestEnroll("edge-7", request);

    expect(
      seen.map(({ init, url }) => [url, init?.method, init?.body])
    ).toEqual([["/api/enroll", "POST", JSON.stringify({ name: "edge-7" })]]);
    expect(result).toEqual({ expiresAt, code: CODE, name: "edge-7", ok: true });
  });

  test("a name the hub refuses, an ended session and a hub that does not answer each say so", async () => {
    const refused = await requestEnroll(
      "not a name",
      recorder(() => Response.json({ error: "x" }, { status: 400 })).request
    );

    const signedOut = await requestEnroll(
      "edge-7",
      recorder(() => new Response(null, { status: 401 })).request
    );

    const offline = await requestEnroll("edge-7", failingRequest);

    const notYours = await requestEnroll(
      "edge-7",
      recorder(() => Response.json({ error: NOT_YOURS }, { status: 403 }))
        .request
    );

    expect(refused).toEqual({
      message:
        "That is not a machine name. Use letters, digits, dots and dashes.",
      ok: false,
      signedOut: false,
    });
    expect(notYours).toMatchObject({ message: NOT_YOURS, ok: false });
    expect(signedOut).toMatchObject({ ok: false, signedOut: true });
    expect(offline).toMatchObject({
      message: NOT_ANSWERING,
      ok: false,
    });
  });
});

describe("describeActionReply for a machine the hub speaks of", () => {
  const MAY_HAVE =
    "edge-7 went away before it answered, and it may have acted on the request. Activity on its page shows whether a run started.";

  const CLOCK =
    "edge-7's clock and this hub's are more than a minute apart. Set the one that is wrong, then try again.";

  const READS_ONLY =
    "edge-7 lets this hub read its workspace's log and board, and ask nothing else of it, so nothing was done. Root on edge-7 can allow the rest, and docs/daemon.md says how.";

  test.each([
    ["update", 403, READS_ONLY],
    ["apply", 403, READS_ONLY],
    ["pair", 403, READS_ONLY],
    ["update", 504, MAY_HAVE],
    ["update", 502, MAY_HAVE],
    ["apply", 504, MAY_HAVE],
    ["apply", 502, CLOCK],
    ["pair", 502, CLOCK],
    [
      "pair",
      409,
      "edge-7 is not connected to this hub now, so nothing was done. Try again once it shows as online.",
    ],
    [
      "update",
      500,
      "edge-7 could not write its action log, so it ran nothing.",
    ],
  ] as const)(
    "the page shows what the hub says of the %s it answered with %i",
    (action, status, error) => {
      expect(describeActionReply(action, "edge-7", status, { error })).toEqual(
        outcome(error)
      );
    }
  );
});

describe("describeActionReply for a hub on Cloudflare", () => {
  test("a hub with no key says which secret to set", () => {
    expect(
      describeActionReply("update", "edge-7", 503, {
        error: "Set the HUB_KEY secret on the Worker.",
      })
    ).toEqual(outcome("Set the HUB_KEY secret on the Worker."));
  });

  test("a machine that answers too late can be asked again", () => {
    expect(describeActionReply("pair", "edge-7", 504)).toEqual(
      outcome("edge-7 did not answer in time. Try again.")
    );
  });
});
