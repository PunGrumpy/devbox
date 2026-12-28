import { memo } from "react";

import { SystemMark } from "@/components/brand";
import { TEXT_LINK } from "@/components/list";
import { StateMark } from "@/components/mark";
import { Clipped } from "@/components/popover";
import { InstallLink, NEAR_NAME, Pick } from "@/components/topology-site";
import type { View } from "@/components/topology-site";
import { msText } from "@/lib/count";
import { latencyOf } from "@/lib/machines";
import type { Site } from "@/lib/topology";
import { hasTold } from "@/lib/topology-order";
import { unknownOn } from "@/lib/topology-words";

interface QuietProps extends View {
  onShow: (site: Site) => void;
  site: Site;
}

const Why = ({ onShow, site }: Pick<QuietProps, "onShow" | "site">) => {
  const { name, of } = site.machine;
  const unknown = unknownOn(of);

  if (hasTold(site) || unknown === null) {
    return (
      <>
        {"It has told more since. "}
        <button
          className={TEXT_LINK}
          onClick={() => {
            onShow(site);
          }}
          type="button"
        >
          Show it
          <span className="sr-only">{` of ${name}`}</span>
        </button>
      </>
    );
  }

  return (
    <>
      {`${unknown.brief} `}
      {unknown.canInstall ? (
        <InstallLink on={name} />
      ) : (
        `devboxd does not run on ${of.kind === "mac" ? "macOS" : "Windows"}.`
      )}
    </>
  );
};

const Shown = ({ found, lit, near, onShow, picked, site }: QuietProps) => {
  const { machine } = site;
  const { of } = machine;
  const latency = latencyOf(of);

  return (
    <li className="border-line flex flex-wrap items-center gap-x-3 border-t py-2 text-sm">
      <span className="-mx-2 min-w-0 @xl:w-36">
        <Pick
          className={`font-heading rounded-chip hover:bg-fg/4 inline-flex min-h-7 max-w-full min-w-0 items-center gap-2 px-2 ${NEAR_NAME}`}
          thing={machine}
          view={{ found, lit, near, picked }}
        >
          <SystemMark machine={of} />
          <Clipped>{machine.name}</Clipped>
        </Pick>
      </span>
      <span className="text-muted flex items-center gap-x-3 text-xs tabular-nums @xl:w-28">
        <span className="flex items-center gap-1">
          <StateMark state={of.state} />
          {machine.text}
        </span>
        {latency === null ? null : <span>{msText(latency)}</span>}
      </span>
      <span className="text-muted min-w-0 text-pretty @max-xl:w-full @xl:flex-1">
        <Why onShow={onShow} site={site} />
      </span>
    </li>
  );
};

/** One line for a machine that does not tell what runs on it: why, and what a person can do. */
export const QuietSite = memo(Shown);
