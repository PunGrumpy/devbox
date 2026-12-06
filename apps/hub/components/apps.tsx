import { Avatar, AvatarFallback } from "@ui-sdk/react/avatar";
import type { PropsWithChildren } from "react";

import { Logo } from "@/components/logo";
import { Clipped, MetricPeek } from "@/components/popover";
import { appsOf, appsWithT3Of, attentionShown } from "@/lib/apps";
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
 * each lapping over the next by 6 of its 20 pixels. A mark under another is cut 1 pixel clear of
 * it, so the gap shows whatever is behind, a hovered row included. A mark is outlined when its app
 * is not running, and carries a dot only when an agent in it needs you. Two apps can share a mark,
 * so the names are in the readout that hover and touch bring up, and in the text a screen reader
 * hears.
 */
export const AppMarks = ({ machine }: { machine: Machine }) => {
  const apps = appsWithT3Of(machine);

  if (apps.length === 0) {
    return null;
  }

  return (
    <MetricPeek
      className="inline-flex shrink-0 items-center"
      focusable={false}
      readout={{ head: "Apps", lines: apps.map(lineOf) }}
    >
      {apps.map((app, index) => (
        <Avatar
          className={`relative grid size-5 shrink-0 place-items-center rounded-full not-first:-ml-1.5 not-first:mask-[radial-gradient(circle_at_-4px_50%,transparent_11px,black_11.5px)] ${MARK[app.state]}`}
          key={app.id}
          style={{ zIndex: apps.length - index }}
        >
          <AvatarFallback className="contents">
            <Logo id={app.id} name={app.name} size={11} />
            <span className="sr-only">{` ${lineOf(app)}`}</span>
          </AvatarFallback>
          {app.attention.length === 0 ? null : (
            <span
              aria-hidden="true"
              className="bg-accent absolute top-0 right-0 size-[5px] rounded-full"
            />
          )}
        </Avatar>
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
