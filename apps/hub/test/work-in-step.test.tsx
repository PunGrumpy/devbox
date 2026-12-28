import { afterAll, afterEach, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { RunMark } from "@/components/mark";

import { step } from "./support/step";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");

class Playing {
  readonly animationName: string;
  startTime: number;

  constructor(animationName: string, startTime: number) {
    this.animationName = animationName;
    this.startTime = startTime;
  }
}

afterEach(() => {
  Reflect.deleteProperty(document, "getAnimations");
  Reflect.deleteProperty(globalThis, "CSSAnimation");
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

test("the dots of marks that came at different moments share one clock, and nothing else does", async () => {
  const playing = [
    new Playing("working", 120),
    new Playing("working", 480),
    new Playing("spin", 300),
  ];

  let asked = 0;

  Object.assign(globalThis, { CSSAnimation: Playing });
  Object.assign(document, {
    getAnimations: () => {
      asked += 1;

      return playing;
    },
  });

  const root = createRoot(document.body);

  await step(() => {
    root.render(
      <>
        <RunMark status="running" />
        <RunMark status="running" />
        <RunMark status="failed" />
      </>
    );
  });

  const frame = Promise.withResolvers<null>();

  requestAnimationFrame(() => {
    frame.resolve(null);
  });
  await frame.promise;

  expect(playing.map(({ startTime }) => startTime)).toEqual([0, 0, 300]);
  expect(asked).toBe(1);

  await step(() => {
    root.unmount();
  });
});
