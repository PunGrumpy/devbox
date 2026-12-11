import { Avatar, AvatarFallback } from "@ui-sdk/react/avatar";
import type { PropsWithChildren } from "react";

import { Logo } from "@/components/logo";
import { Clipped, MetricPeek } from "@/components/popover";
import { appsOf, appsWithT3Of, attentionShown, circlesOf } from "@/lib/apps";
import type { AppView } from "@/lib/apps";
import type { Machine } from "@/lib/machines";

const STATE_LABEL = {
  installed: "Installed",
  running: "Running",
  stopped: "Not running",
} satisfies Record<AppView["state"], string>;

const MARK = {
  installed: "bg-wash text-soft",
  running: "bg-wash text-soft",
  stopped: "text-muted inset-ring-rule inset-ring",
} satisfies Record<AppView["state"], string>;

const lineOf = (app: AppView) => {
  if (app.attention.length > 0) {
    const { more, shown } = attentionShown(app.attention);
    const rest = more === 0 ? "" : `, and ${more} more`;

    return `${app.name}: ${shown.map(({ sentence }) => sentence).join(", ")}${rest}`;
  }

  return `${app.name}, ${STATE_LABEL[app.state].toLowerCase()}`;
};

/**
 * One round mark per app on the machine, T3 Code first, for the table and the machine cards,
 * each lapping over the next by 6 of its 20 pixels. Apps drawn with the same mark share a circle,
 * at most `limit` circles are drawn, and the apps past them are counted after the stack. A mark is
 * drawn to fit inside its circle, which clips it. A circle under another is cut 1 pixel clear of
 * it, so the gap shows whatever is behind, a hovered row included. A circle is outlined when every
 * app in it is stopped, and carries a dot, outside its clip and over its edge, when an agent in
 * one of them needs you. The names are in the readout that hover and touch bring up, and in the
 * text a screen reader hears, every app included.
 */
export const AppMarks = ({
  limit,
  machine,
}: {
  /** How many circles to draw before the rest are counted, three unless given. */
  limit?: number;
  machine: Machine;
}) => {
  const apps = appsWithT3Of(machine);

  if (apps.length === 0) {
    return null;
  }

  const { circles, more } = circlesOf(apps, limit);

  return (
    <MetricPeek
      className="inline-flex shrink-0 items-center"
      focusable={false}
      readout={{ head: "Apps", lines: apps.map(lineOf) }}
    >
      {circles.map((circle, index) => (
        <span
          className="relative size-5 shrink-0 not-first:-ml-1.5"
          key={circle.id}
          style={{ zIndex: circles.length - index }}
        >
          <Avatar
            className={`grid size-5 place-items-center overflow-hidden rounded-full ${index === 0 ? "" : "mask-[radial-gradient(circle_at_-4px_50%,transparent_11px,black_11.5px)]"} ${MARK[circle.stopped ? "stopped" : "running"]}`}
          >
            <AvatarFallback className="contents">
              <Logo fit id={circle.id} name={circle.name} size={11} />
            </AvatarFallback>
          </Avatar>
          {circle.attention ? (
            <span
              aria-hidden="true"
              className="bg-accent absolute top-0 right-0 size-1.5 rounded-full"
            />
          ) : null}
        </span>
      ))}
      {more === 0 ? null : (
        <span
          aria-hidden="true"
          className="text-muted ml-1.5 text-xs tabular-nums before:content-[attr(data-more)]"
          data-more={`+${more}`}
        />
      )}
      {apps.map((app) => (
        <span className="sr-only" key={app.id}>{` ${lineOf(app)}`}</span>
      ))}
    </MetricPeek>
  );
};

/** A row in the one panel that lists a machine's apps. */
export const APP_ROW = "border-rule-half border-t p-4 first:border-t-0";

const LOGO_TILE = {
  installed: "bg-wash text-soft",
  running: "bg-wash text-ink",
  stopped: "border-rule text-muted border",
} satisfies Record<AppView["state"], string>;

const AppRow = ({ app, children }: PropsWithChildren<{ app: AppView }>) => (
  <li className={APP_ROW}>
    <div className="flex items-center gap-4">
      <span
        className={`squircle grid size-14 shrink-0 place-items-center rounded-(--radius-icon) ${LOGO_TILE[app.state]}`}
      >
        <Logo id={app.id} name={app.name} size={24} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <Clipped>{app.name}</Clipped>
          {app.version === null ? null : (
            <span className="text-muted text-nav font-mono">{app.version}</span>
          )}
        </div>
        <Clipped className="text-nav text-muted mt-0.5">
          {[STATE_LABEL[app.state], app.detail]
            .filter((part) => part !== null)
            .join(", ")}
        </Clipped>
      </div>
    </div>
    {children}
  </li>
);

const Attention = ({ app }: { app: AppView }) => {
  const { more, shown } = attentionShown(app.attention);

  return (
    <ul className="border-rule-half text-nav mt-3 ml-18 flex flex-col gap-1 border-t pt-3">
      {shown.map(({ key, sentence }) => (
        <li className="flex items-center gap-2" key={key}>
          <span
            aria-hidden="true"
            className="bg-accent size-[7px] shrink-0 rounded-full"
          />
          <span className="text-ink">{sentence}</span>
        </li>
      ))}
      {more === 0 ? null : (
        <li className="text-soft pl-[15px]">{`And ${more} more in ${app.name}.`}</li>
      )}
    </ul>
  );
};

/**
 * A row for every app on the machine, to follow T3 Code's in one list, with Rex's programs that
 * need you first in its row.
 */
export const AppRows = ({ machine }: { machine: Machine }) => (
  <>
    {appsOf(machine).map((app) => (
      <AppRow app={app} key={app.id}>
        {app.attention.length === 0 ? null : <Attention app={app} />}
      </AppRow>
    ))}
  </>
);
