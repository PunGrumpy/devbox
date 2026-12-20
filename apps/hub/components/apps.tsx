import { Avatar, AvatarFallback } from "@ui-sdk/react/avatar";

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
  installed: "bg-fg/4 text-muted",
  running: "bg-fg/4 text-muted",
  stopped: "text-muted inset-ring-line inset-ring",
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
          className="relative size-5 shrink-0 not-first:-ml-2"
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
              className="bg-severity-warning absolute top-0 right-0 size-1.5 rounded-full shadow-[0_0_0_1px_var(--surface)]"
            />
          ) : null}
        </span>
      ))}
      {more === 0 ? null : (
        <span
          aria-hidden="true"
          className="text-muted ml-2 text-xs tabular-nums before:content-[attr(data-more)]"
          data-more={`+${more}`}
        />
      )}
      {apps.map((app) => (
        <span className="sr-only" key={app.id}>{` ${lineOf(app)}`}</span>
      ))}
    </MetricPeek>
  );
};

/** Every app on the machine on a line of its own. What its agents wait for is in Needs a look. */
export const AppLines = ({ machine }: { machine: Machine }) => (
  <ul>
    {appsOf(machine).map(({ detail, id, name, state, version }) => (
      <li
        className="flex min-h-8 items-center justify-between gap-4 text-sm"
        key={id}
      >
        <Clipped>
          {name}
          {version === null ? null : (
            <span className="text-muted tabular-nums">{` ${version}`}</span>
          )}
        </Clipped>
        <span className="text-muted shrink-0">
          {[STATE_LABEL[state], detail]
            .filter((part) => part !== null)
            .join(", ")}
        </span>
      </li>
    ))}
  </ul>
);
