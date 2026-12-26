"use client";

import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import { Dot, Panel, Swap, Tick } from "@/components/mock";
import { DEPLOY_STEPS } from "@/lib/content";
import { deployAt, RESTING } from "@/lib/deploy-story";
import type { Deploy } from "@/lib/deploy-story";
import { useReducedMotion } from "@/lib/motion";

const TICK_MS = 100;

const leaveAsIs = () => null;

const isSame = (a: Deploy, b: Deploy) =>
  a.done === b.done && a.release === b.release;

const useDeploy = (box: RefObject<HTMLElement | null>) => {
  const still = useReducedMotion();
  const [deploy, setDeploy] = useState(RESTING);

  useEffect(() => {
    if (still || box.current === null) {
      return leaveAsIs;
    }

    let elapsed = 0;
    let seen = false;

    const watch = new IntersectionObserver(
      ([entry]) => {
        seen = entry?.isIntersecting ?? false;
      },
      { threshold: 0.6 }
    );

    watch.observe(box.current);

    const tick = setInterval(() => {
      if (seen) {
        elapsed += TICK_MS;

        const next = deployAt(elapsed);
        setDeploy((now) => (isSame(now, next) ? now : next));
      }
    }, TICK_MS);

    return () => {
      watch.disconnect();
      clearInterval(tick);
    };
  }, [box, still]);

  return still ? RESTING : deploy;
};

/**
 * A deploy as it goes: the steps tick off in turn, and the release visitors get changes only once
 * the new one has passed its check. It plays while it is on screen, and rests on a live release.
 */
export const DeployMock = () => {
  const box = useRef<HTMLDivElement>(null);
  const { done, release, visitors } = useDeploy(box);
  const live = done === DEPLOY_STEPS.length;

  return (
    <div className="min-w-0" data-visitors={visitors} ref={box}>
      <Panel className="-mb-12 pb-6 md:-mb-16 md:pb-8">
        <div className="border-line flex items-center gap-3 border-b px-4 py-3">
          <span className="grid w-4 shrink-0 place-items-center">
            <Dot state={live ? "ok" : "busy"} />
          </span>
          <span className="text-fg text-sm font-medium tabular-nums">
            Release <Swap>{String(release)}</Swap>
            <span className="max-[30rem]:sr-only">
              {" "}
              <Swap>{live ? "is live" : "is deploying"}</Swap>
            </span>
          </span>
          <span className="text-muted ml-auto text-xs whitespace-nowrap tabular-nums">
            Visitors get{" "}
            <span className="text-fg">
              <Swap>{String(visitors)}</Swap>
            </span>
          </span>
        </div>
        <ol className="divide-line divide-y">
          {DEPLOY_STEPS.map(({ does, name }, index) => (
            <li className="flex items-center gap-3 px-4 py-3" key={name}>
              <Tick busy={index === done} on={index < done} />
              <span className="min-w-0 text-sm min-[30rem]:flex">
                <span
                  className={`block w-16 shrink-0 transition-colors duration-200 ${index > done ? "text-muted" : "text-fg"}`}
                >
                  {name}
                </span>
                <span className="text-muted block truncate">{does}</span>
              </span>
            </li>
          ))}
        </ol>
      </Panel>
    </div>
  );
};
