import { expect, test } from "bun:test";

const { Function: real } = globalThis;
const made: string[] = [];

globalThis.Function = new Proxy(real, {
  construct: (target, args: string[]) => {
    made.push(args.join(", "));

    return Reflect.construct(target, args);
  },
});

await import("@/components/hub");

globalThis.Function = real;

test("the page makes no code out of text as it starts, which the hub's policy refuses", () => {
  expect(made).toEqual([]);
});
