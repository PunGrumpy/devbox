import type { PropsWithChildren, ReactNode } from "react";

import type { Station } from "@/lib/stations";

const Glyph = ({ children }: PropsWithChildren) => (
  <svg
    aria-hidden="true"
    className="size-4 shrink-0"
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="1.25"
    viewBox="0 0 16 16"
  >
    {children}
  </svg>
);

const WORLD_GLYPHS = {
  factory: (
    <path d="M1.75 8V5.5L5 3.5v2l3.25-2v2l3.25-2V8M1.75 8h12.5M3 11.75h10a1.75 1.75 0 0 0 0-3.5H3a1.75 1.75 0 0 0 0 3.5Zm1.5 0v2m7-2v2" />
  ),
  hq: (
    <path d="M4.25 14V6.5h7.5V14M2.5 14h11M3 6.5h10v-3H3zM8 3.5V1.75M6.75 9v0m2.5 0v0m-2.5 2.5v0m2.5 0v0" />
  ),
  launch: (
    <path d="M8 1.5c1.75 1.25 2.25 3 2.25 4.75v4.25h-4.5V6.25C5.75 4.5 6.25 2.75 8 1.5Zm-2.25 6L4 9.25V11h1.75m4.5-3.5L12 9.25V11h-1.75M8 5.75v0M8 12v.75M2.5 14.25h11" />
  ),
  market: (
    <path d="M2.75 2.5h10.5l1 3.25a2 2 0 0 1-3.13 1 2.08 2.08 0 0 1-3.12 0 2.08 2.08 0 0 1-3.13 0 2 2 0 0 1-3.12-1zM3 7.5v6.25M13 7.5v6.25M3 10.5h10" />
  ),
  restaurant: (
    <path d="M2 5.5h9.5a4.75 4.25 0 0 1-9.5 0Zm9.5 0 3-1.75M5 1.75v1.5m3-1.5v1.5m-1.25 8c1.25.75 1.5 1.5 1.5 2a1.5 1.5 0 0 1-3 0c0-.75.75-1 1.5-2Z" />
  ),
} satisfies Record<string, ReactNode>;

const isDrawn = (world: string): world is keyof typeof WORLD_GLYPHS =>
  Object.hasOwn(WORLD_GLYPHS, world);

/** A world as a small drawing of what stands in it, for the switch between them. */
export const WorldGlyph = ({ world }: { world: string }) => (
  <Glyph>
    {isDrawn(world) ? (
      WORLD_GLYPHS[world]
    ) : (
      <path d="m8 1.75 5.5 3v6.5L8 14.25l-5.5-3v-6.5zm-5.5 3L8 7.75l5.5-3M8 7.75v6.5" />
    )}
  </Glyph>
);

const TOOL_GLYPHS = {
  floor: (
    <>
      <rect height="11" rx="2.5" width="13" x="1.5" y="2.5" />
      <path d="M10 2.5v11" />
    </>
  ),
  labels: (
    <path d="M2.25 4.5a1.5 1.5 0 0 1 1.5-1.5h5.5L14 8l-4.75 5h-5.5a1.5 1.5 0 0 1-1.5-1.5zM5.5 8v0" />
  ),
  pause: <path d="M5.5 3.5v9m5-9v9" />,
  play: <path d="M5 3.25v9.5L12.5 8z" />,
  screen: (
    <path d="M2.5 6V4A1.5 1.5 0 0 1 4 2.5h2m4 0h2A1.5 1.5 0 0 1 13.5 4v2m0 4v2a1.5 1.5 0 0 1-1.5 1.5h-2m-4 0H4A1.5 1.5 0 0 1 2.5 12v-2" />
  ),
  tour: (
    <>
      <circle cx="3.5" cy="12" r="1.5" />
      <circle cx="12.5" cy="4" r="1.5" />
      <path d="M5 12h4.75a2 2 0 0 0 0-4h-3.5a2 2 0 0 1 0-4H11" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type ToolGlyphName = keyof typeof TOOL_GLYPHS;

/** A tool of the floor, by what it does. */
export const ToolGlyph = ({ name }: { name: ToolGlyphName }) => (
  <Glyph>{TOOL_GLYPHS[name]}</Glyph>
);

const PLACE_GLYPHS = {
  agent: (
    <>
      <rect height="4.5" rx="1.5" width="12" x="2" y="2.5" />
      <rect height="4.5" rx="1.5" width="12" x="2" y="9" />
      <path d="M4.75 4.75v0m0 6.5v0" />
    </>
  ),
  board: (
    <>
      <rect height="11" rx="2" width="12" x="2" y="2.5" />
      <path d="M6 5v6M10 5v3.5" />
    </>
  ),
  merged: (
    <>
      <circle cx="4.5" cy="3.75" r="1.5" />
      <circle cx="4.5" cy="12.25" r="1.5" />
      <circle cx="11.5" cy="8" r="1.5" />
      <path d="M4.5 5.25v5.5m0-5.5c.25 1.75 1.75 2.75 5.5 2.75" />
    </>
  ),
  "pull-request": (
    <>
      <circle cx="4.5" cy="4" r="1.5" />
      <circle cx="4.5" cy="12" r="1.5" />
      <circle cx="11.5" cy="12" r="1.5" />
      <path d="M4.5 5.5v5M8 4h2a1.5 1.5 0 0 1 1.5 1.5v5" />
    </>
  ),
} satisfies Record<Station, ReactNode>;

/** What stands at a place of the floor: a machine where `at` is null, or else the work at a station. */
export const PlaceGlyph = ({ at }: { at: Station | null }) => (
  <Glyph>{PLACE_GLYPHS[at ?? "agent"]}</Glyph>
);
