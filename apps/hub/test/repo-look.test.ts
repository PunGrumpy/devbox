import { expect, test } from "bun:test";

import type { FetchLike } from "@/lib/auth";
import { lookAt } from "@/lib/repo-look";

const REPO = { url: "https://github.com/example/web" };

const lookWith = async (request: FetchLike, branch: string | null = null) =>
  await lookAt({ ...REPO, branch }, new AbortController().signal, request);

const answering = (response: Response) => {
  const request: FetchLike = () => response.clone();

  return request;
};

const late: FetchLike = async () =>
  await Promise.reject(new DOMException("late", "TimeoutError"));

test("a repo that was read says how to deploy it", async () => {
  const said = {
    branch: "main",
    dockerfile: true,
    env: ["DATABASE_URL"],
    port: null,
  };

  expect(await lookWith(answering(Response.json(said)))).toEqual({
    kind: "read",
    said,
  });
});

test("the branch is asked for only where there is one", async () => {
  const heard: string[] = [];

  const request: FetchLike = (url) => {
    heard.push(url);

    return Response.json({});
  };

  await lookWith(request);
  await lookWith(request, "");
  await lookWith(request, "feat/new");

  expect(heard).toEqual([
    "/api/repo?url=https%3A%2F%2Fgithub.com%2Fexample%2Fweb",
    "/api/repo?url=https%3A%2F%2Fgithub.com%2Fexample%2Fweb",
    "/api/repo?branch=feat%2Fnew&url=https%3A%2F%2Fgithub.com%2Fexample%2Fweb",
  ]);
});

test("one the hub finds no public repo at may be private, unless a branch was asked for", async () => {
  const request = answering(
    Response.json({ error: "GitHub shows no public repo." }, { status: 404 })
  );

  expect(await lookWith(request)).toEqual({
    kind: "unread",
    missing: true,
    why: "GitHub shows no public repo.",
  });
  expect(await lookWith(request, "gone")).toMatchObject({ missing: false });
});

test("a hub from before it read repos leaves the rest to the person", async () => {
  expect(
    await lookWith(
      answering(Response.json({ error: "Nothing is here." }, { status: 404 }))
    )
  ).toEqual({
    kind: "unread",
    missing: false,
    why: "The hub could not read this repo. Check the rest by hand.",
  });
});

test("an answer that never came, or that is not one, does the same", async () => {
  expect(await lookWith(late)).toMatchObject({
    why: "The repo took too long to read. Check the rest by hand.",
  });
  expect(await lookWith(answering(Response.json({ port: "x" })))).toMatchObject(
    {
      why: "The hub could not read this repo. Check the rest by hand.",
    }
  );
});

test("someone signed out is told so elsewhere", async () => {
  expect(await lookWith(answering(Response.json({}, { status: 401 })))).toEqual(
    {
      kind: "signed-out",
    }
  );
});
