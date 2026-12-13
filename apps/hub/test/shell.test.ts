import { expect, test } from "bun:test";

import { shellTokens } from "@/lib/shell";

const kinds = (line: string) =>
  shellTokens(line)
    .filter(({ text }) => text.trim() !== "")
    .map(({ kind, text }) => `${text}=${kind}`);

test("the program is a function, its flags are properties", () => {
  expect(kinds("devbox machines --json")).toEqual([
    "devbox=function",
    "machines=plain",
    "--json=property",
  ]);
});

test("a pipe is an operator and starts a new command", () => {
  expect(kinds("curl -s http://example.com/api | sh -s")).toEqual([
    "curl=function",
    "-s=property",
    "http://example.com/api=plain",
    "|=operator",
    "sh=function",
    "-s=property",
  ]);
});

test("the pieces join back into the line", () => {
  const line = "curl  -s http://example.com/api/machines";

  expect(
    shellTokens(line)
      .map(({ text }) => text)
      .join("")
  ).toBe(line);
  expect(shellTokens(line).map(({ at }) => at)).toEqual([0, 4, 6, 8, 9]);
});

test("a setting on each line is a name to set and its value", () => {
  expect(kinds("HUB_URL=https://hub.example.com\nGITHUB_CLIENT_ID=")).toEqual([
    "HUB_URL==property",
    "https://hub.example.com=plain",
    "GITHUB_CLIENT_ID==property",
  ]);
});

test("a setting's pieces join back into the text", () => {
  const text = "HUB_URL=https://hub.example.com\nGITHUB_CLIENT_ID=";

  expect(
    shellTokens(text)
      .map(({ text: piece }) => piece)
      .join("")
  ).toBe(text);
  expect(shellTokens(text).map(({ at }) => at)).toEqual([0, 8, 31, 32]);
});
