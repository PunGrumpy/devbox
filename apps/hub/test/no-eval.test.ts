import { afterAll, expect, test } from "bun:test";

const { Function: real } = globalThis;

afterAll(() => {
  globalThis.Function = real;
});

test("the page makes no code out of text as it starts, which the hub's policy refuses", async () => {
  const made: string[] = [];

  globalThis.Function = new Proxy(real, {
    construct: (target, args: string[]) => {
      made.push(args.join(", "));

      return Reflect.construct(target, args);
    },
  });

  await import("@/components/hub");

  expect(made).toEqual([]);
});
