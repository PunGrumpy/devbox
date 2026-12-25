import { describe, expect, test } from "bun:test";

import type { FetchLike } from "@/lib/auth";
import { requestDeploy, requestProjectLog } from "@/lib/project-ops";

import { project } from "./support/projects";

const SHOP = project("shop");
const { machine: _machine, online: _online, ...REPORT } = SHOP;

const answering = (
  response: Response,
  heard: [string, RequestInit?][] = []
) => {
  const request: FetchLike = (url, init) => {
    heard.push([url, init]);

    return response.clone();
  };

  return request;
};

const timedOut: FetchLike = async () =>
  await Promise.reject(new DOMException("late", "TimeoutError"));

const LOG = {
  cut: false,
  lines: ["Building"],
  log: "deploy",
  project: REPORT,
  release: "2",
};

describe("asking a machine to deploy", () => {
  test("names the project alone, and answers with the release", async () => {
    const heard: [string, RequestInit?][] = [];

    const outcome = await requestDeploy(
      SHOP,
      null,
      answering(
        Response.json({ project: "shop", release: "2" }, { status: 202 }),
        heard
      )
    );

    expect(outcome).toEqual({ ok: true, value: "2" });
    expect(heard[0]?.[0]).toBe("/api/machines/edge-7/deploy");
    expect(heard[0]?.[1]?.body).toBe('{"project":"shop"}');
  });

  test("names the release it goes back to", async () => {
    const heard: [string, RequestInit?][] = [];

    await requestDeploy(
      SHOP,
      "1",
      answering(
        Response.json({ project: "shop", release: "1" }, { status: 202 }),
        heard
      )
    );

    expect(heard[0]?.[1]?.body).toBe('{"project":"shop","release":"1"}');
  });

  test("says the hub's own words when it is refused", async () => {
    const error =
      "edge-7 is already deploying that project. Try again once it ends.";

    expect(
      await requestDeploy(
        SHOP,
        null,
        answering(Response.json({ error }, { status: 409 }))
      )
    ).toEqual({ message: error, ok: false, signedOut: false });
  });

  test("says it may have started when no answer came in time", async () => {
    expect(await requestDeploy(SHOP, null, timedOut)).toEqual({
      message:
        "The hub did not answer in time, and edge-7 may have started the deploy. The project's releases show whether it did.",
      ok: false,
      signedOut: false,
    });
  });

  test("takes an answer that names no release for no answer", async () => {
    expect(
      await requestDeploy(
        SHOP,
        null,
        answering(Response.json({}, { status: 202 }))
      )
    ).toMatchObject({ message: "edge-7 did not start the deploy.", ok: false });
  });
});

describe("reading a project's log", () => {
  test("asks for the lines of one release, and answers with the project too", async () => {
    const heard: [string, RequestInit?][] = [];

    const outcome = await requestProjectLog(
      SHOP,
      { log: "deploy", release: "2" },
      answering(Response.json(LOG), heard)
    );

    expect(outcome).toEqual({ ok: true, value: LOG });
    expect(heard[0]?.[0]).toBe(
      "/api/machines/edge-7/project-log?log=deploy&lines=200&project=shop&release=2"
    );
  });

  test("names no release for the one that is live", async () => {
    const heard: [string, RequestInit?][] = [];

    await requestProjectLog(
      SHOP,
      { log: "app", release: null },
      answering(Response.json(LOG), heard)
    );

    expect(heard[0]?.[0]).not.toContain("release");
  });

  test("says when the machine gave none", async () => {
    expect(
      await requestProjectLog(
        SHOP,
        { log: "app", release: null },
        answering(new Response("<html>"))
      )
    ).toMatchObject({ message: "edge-7 gave no log for shop.", ok: false });
  });
});
