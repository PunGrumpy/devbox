import Image from "next/image";
import type { SVGProps } from "react";

import type { MachineKind, MachineState } from "@/lib/machines";

type IconProps = SVGProps<SVGSVGElement>;

const Glyph = ({ children, ...props }: IconProps) => (
  <svg
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="1.25"
    viewBox="0 0 16 16"
    {...props}
  >
    {children}
  </svg>
);

/** Rex's search glyph, which Rex draws with a 1.5 stroke. */
export const SearchIcon = (props: IconProps) => (
  <Glyph strokeWidth="1.5" {...props}>
    <circle cx="7" cy="7" r="4.75" />
    <path d="m10.5 10.5 3.25 3.25" />
  </Glyph>
);

interface CopyIconProps extends IconProps {
  copied: boolean;
}

/** Rex's copy glyph, and the check it turns into. */
export const CopyIcon = ({ copied, ...props }: CopyIconProps) => (
  <Glyph {...props}>
    {copied ? (
      <path d="M3.5 8.5l3 3 6-7" />
    ) : (
      <g>
        <rect height="8" rx="2" width="8" x="5.5" y="5.5" />
        <path d="M10.5 5.5v-1a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h1" />
      </g>
    )}
  </Glyph>
);

/** Rex's menu glyph: two bars on a 20 grid, which the stylesheet turns into a cross. */
export const MenuIcon = () => (
  <svg
    aria-hidden="true"
    fill="none"
    height="20"
    stroke="currentColor"
    strokeLinecap="round"
    strokeWidth="1.5"
    viewBox="0 0 20 20"
    width="20"
  >
    <path className="bar-top" d="M3.5 7.25h13" />
    <path className="bar-bottom" d="M3.5 12.75h13" />
  </svg>
);

/** Rex's chevron on its 24 grid, turned to point up. */
export const ChevronIcon = (props: IconProps) => (
  <svg
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="2.5"
    viewBox="0 0 24 24"
    {...props}
  >
    <path d="M5 15l7-7 7 7" />
  </svg>
);

/** Two chevrons, one up and one down, on a trigger that switches between several. */
export const UpDownIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M5.5 6 8 3.5 10.5 6m-5 4L8 12.5 10.5 10" />
  </Glyph>
);

/** Three dots in a row, on a button that opens more of what can be done. */
export const MoreIcon = (props: IconProps) => (
  <Glyph fill="currentColor" stroke="none" {...props}>
    <circle cx="3.5" cy="8" r="1.25" />
    <circle cx="8" cy="8" r="1.25" />
    <circle cx="12.5" cy="8" r="1.25" />
  </Glyph>
);

export const CloseIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="m4.5 4.5 7 7m0-7-7 7" />
  </Glyph>
);

export const CheckIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M3.5 8.5l3 3 6-7" />
  </Glyph>
);

export const OverviewIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M2.5 7.5 8 3l5.5 4.5v4.5a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2z" />
  </Glyph>
);

export const MachinesIcon = (props: IconProps) => (
  <Glyph {...props}>
    <rect height="4.5" rx="2" width="11" x="2.5" y="2.5" />
    <rect height="4.5" rx="2" width="11" x="2.5" y="9" />
  </Glyph>
);

export const ActivityIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M1.75 8h2.5l2-4.5 3.5 9 2-4.5h2.5" />
  </Glyph>
);

export const AgentsIcon = (props: IconProps) => (
  <Glyph {...props}>
    <circle cx="8" cy="5.5" r="2.75" />
    <path d="M3 13.5a5 5 0 0 1 10 0" />
  </Glyph>
);

export const ApiIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M5.5 5 2.5 8l3 3m5-6 3 3-3 3" />
  </Glyph>
);

export const SettingsIcon = (props: IconProps) => (
  <Glyph {...props}>
    <circle cx="8" cy="8" r="2" />
    <path d="M8 2v1.5m0 9V14M2 8h1.5m9 0H14M3.75 3.75l1.06 1.06m6.38 6.38 1.06 1.06m-8.5 0 1.06-1.06m6.38-6.38 1.06-1.06" />
  </Glyph>
);

export const PlusIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M8 3.5v9M3.5 8h9" />
  </Glyph>
);

export const RefreshIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M13.5 8a5.5 5.5 0 1 1-1.61-3.89" />
    <path d="M12.25 1.75v2.5h-2.5" />
  </Glyph>
);

export const ReturnIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M12.5 3.5V8a2 2 0 0 1-2 2h-7M6 7.5 3.5 10 6 12.5" />
  </Glyph>
);

/** Three sheets stacked, for a machine's services. */
export const ServicesIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M8 2.5 13.5 5.25 8 8 2.5 5.25z" />
    <path d="m2.5 8 5.5 2.75L13.5 8M2.5 10.75 8 13.5l5.5-2.75" />
  </Glyph>
);

/** A chip with its pins, for the processes a machine runs. */
export const ProcessesIcon = (props: IconProps) => (
  <Glyph {...props}>
    <rect height="8" rx="1.75" width="8" x="4" y="4" />
    <rect height="3" rx="0.5" width="3" x="6.5" y="6.5" />
    <path d="M6.5 2v2m3-2v2m-3 8v2m3-2v2M2 6.5h2m-2 3h2m8-3h2m-2 3h2" />
  </Glyph>
);

/** A globe, for what a machine listens on. */
export const NetworkIcon = (props: IconProps) => (
  <Glyph {...props}>
    <circle cx="8" cy="8" r="5.75" />
    <path d="M2.25 8h11.5M8 2.25c1.6 1.7 2.25 3.6 2.25 5.75S9.6 12.05 8 13.75C6.4 12.05 5.75 10.15 5.75 8S6.4 3.95 8 2.25" />
  </Glyph>
);

/** An arrow up out of a circle, for what waits to be installed. */
export const UpdatesIcon = (props: IconProps) => (
  <Glyph {...props}>
    <circle cx="8" cy="8" r="5.75" />
    <path d="M8 10.75v-5.5M5.75 7.5 8 5.25l2.25 2.25" />
  </Glyph>
);

/** Lines of text of unequal length, for a journal. */
export const LogsIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M3 4h10M3 7h7M3 10h10M3 13h5" />
  </Glyph>
);

/** A box with its lid, for what devbox sets up in a workspace. */
export const WorkspaceIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M2.5 5.5h11v6a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2zM2 3.25a.75.75 0 0 1 .75-.75h10.5a.75.75 0 0 1 .75.75V5.5H2zM6.5 8.25h3" />
  </Glyph>
);

/** A cube, for a service the page has no mark for. */
export const UnitIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M8 2.25 13.25 5v6L8 13.75 2.75 11V5z" />
    <path d="M2.75 5 8 7.75 13.25 5M8 7.75v6" />
  </Glyph>
);

/** A circle with a check, for a machine that is online. */
export const LiveIcon = (props: IconProps) => (
  <Glyph strokeWidth="1.5" {...props}>
    <circle cx="8" cy="8" r="5.75" />
    <path d="m5.75 8.1 1.6 1.6 3-3.2" />
  </Glyph>
);

/** A circle struck through, for a machine that is offline. */
export const DownIcon = (props: IconProps) => (
  <Glyph strokeWidth="1.5" {...props}>
    <circle cx="8" cy="8" r="5.75" />
    <path d="m4 12 8-8" />
  </Glyph>
);

const Mark = ({ children, ...props }: IconProps) => (
  <svg
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="1.6"
    viewBox="0 0 12 12"
    {...props}
  >
    {children}
  </svg>
);

/** A status's check at ten pixels, on the 12 grid and 1.6 stroke of Rex's small list check. */
export const TickMark = (props: IconProps) => (
  <Mark {...props}>
    <path d="M2 6.4l2.6 2.6L10 3.4" />
  </Mark>
);

/** A status's cross at ten pixels, drawn like `TickMark`. */
export const CrossMark = (props: IconProps) => (
  <Mark {...props}>
    <path d="m3 3 6 6m0-6-6 6" />
  </Mark>
);

const ComputerGlyph = () => (
  <g fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d="M19 4H5c-.932 0-1.398 0-1.765.152a2 2 0 0 0-1.083 1.083C2 5.602 2 6.068 2 7s0 1.398.152 1.765a2 2 0 0 0 1.083 1.083C3.602 10 4.068 10 5 10h14c.932 0 1.398 0 1.765-.152a2 2 0 0 0 1.083-1.083C22 8.398 22 7.932 22 7s0-1.398-.152-1.765a2 2 0 0 0-1.083-1.083C20.398 4 19.932 4 19 4m0 10H5c-.932 0-1.398 0-1.765.152a2 2 0 0 0-1.083 1.083C2 15.602 2 16.068 2 17s0 1.398.152 1.765a2 2 0 0 0 1.083 1.083C3.602 20 4.068 20 5 20h14c.932 0 1.398 0 1.765-.152a2 2 0 0 0 1.083-1.083C22 18.398 22 17.932 22 17s0-1.398-.152-1.765a2 2 0 0 0-1.083-1.083C20.398 14 19.932 14 19 14" />
    <path d="M6.125 7H6m.25 0a.25.25 0 1 1-.5 0a.25.25 0 0 1 .5 0m3.875 0H10m.25 0a.25.25 0 1 1-.5 0a.25.25 0 0 1 .5 0M6.125 17H6m.25 0a.25.25 0 1 1-.5 0a.25.25 0 0 1 .5 0m3.875 0H10m.25 0a.25.25 0 1 1-.5 0a.25.25 0 0 1 .5 0" />
  </g>
);

const MacGlyph = () => (
  <path
    fill="none"
    strokeLinecap="round"
    strokeLinejoin="round"
    d="M20.5 16.5v-8c0-2.357 0-3.536-.732-4.268C19.035 3.5 17.857 3.5 15.5 3.5h-7c-2.357 0-3.536 0-4.268.732S3.5 6.143 3.5 8.5v8m18.484 4H2.016c-.383 0-.632-.391-.461-.724L3.5 16.5h17l1.945 3.276a.5.5 0 0 1-.46.724"
  />
);

const RemoteGlyph = () => (
  <path
    fill="none"
    strokeLinecap="round"
    strokeLinejoin="round"
    d="M17.478 10h.022a4.5 4.5 0 1 1 0 9H7a5 5 0 0 1-.48-9.977M17.478 10q.021-.247.022-.5a5.5 5.5 0 0 0-10.98-.477M17.478 10a5.5 5.5 0 0 1-1.235 3M6.52 9.023Q6.757 9 7 9c1.126 0 2.165.372 3 1"
  />
);

const VmGlyph = () => (
  <path
    fill="none"
    strokeLinecap="round"
    strokeLinejoin="round"
    d="M12 2.5a6 6 0 0 1 6 6c0 .552.455.987.99 1.123A4.002 4.002 0 0 1 18 17.5H7a5 5 0 0 1-1.616-9.733a1.3 1.3 0 0 0 .833-.873A6 6 0 0 1 12 2.5m0 15v4m0 0H6m6 0h6"
  />
);

const WindowsGlyph = () => (
  <path
    fill="none"
    strokeLinecap="round"
    strokeLinejoin="round"
    d="M14 21h2m-2 0a1.5 1.5 0 0 1-1.5-1.5V17H12m2 4h-4m0 0H8m2 0a1.5 1.5 0 0 0 1.5-1.5V17h.5m0 0v4m4-18H8c-2.828 0-4.243 0-5.121.879C2 4.757 2 6.172 2 9v2c0 2.828 0 4.243.879 5.121C3.757 17 5.172 17 8 17h8c2.828 0 4.243 0 5.121-.879C22 15.243 22 13.828 22 11V9c0-2.828 0-4.243-.879-5.121C20.243 3 18.828 3 16 3"
  />
);

const WslGlyph = () => (
  <g fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d="m7.5 7.5l1.227 1.057c.515.445.773.667.773.943s-.258.498-.773.943L7.5 11.5m4 1h4" />
    <path d="M12 21c3.75 0 5.625 0 6.939-.955a5 5 0 0 0 1.106-1.106C21 17.625 21 15.749 21 12s0-5.625-.955-6.939a5 5 0 0 0-1.106-1.106C17.625 3 15.749 3 12 3s-5.625 0-6.939.955A5 5 0 0 0 3.955 5.06C3 6.375 3 8.251 3 12s0 5.625.955 6.939a5 5 0 0 0 1.106 1.106C6.375 21 8.251 21 12 21" />
  </g>
);

const KindGlyph = ({ kind }: { kind: MachineKind }) => {
  if (kind === "mac") {
    return <MacGlyph />;
  }

  if (kind === "windows") {
    return <WindowsGlyph />;
  }

  if (kind === "wsl") {
    return <WslGlyph />;
  }

  if (kind === "vm") {
    return <VmGlyph />;
  }

  return kind === "remote" ? <RemoteGlyph /> : <ComputerGlyph />;
};

const TILE_CLASS = {
  offline: "border-rule text-muted border",
  online: "bg-wash text-ink",
} satisfies Record<MachineState, string>;

interface KindIconProps {
  kind: MachineKind;
  state: MachineState;
}

/** Glyphs from Hugeicons (MIT), on the 24 grid and 1.5 stroke of Rex's operating system icons. */
export const KindIcon = ({ kind, state }: KindIconProps) => (
  <span
    className={`squircle grid size-14 shrink-0 place-items-center rounded-(--radius-icon) ${TILE_CLASS[state]}`}
  >
    <svg
      aria-hidden="true"
      className="size-7"
      stroke="currentColor"
      strokeWidth="1.5"
      viewBox="0 0 24 24"
    >
      <KindGlyph kind={kind} />
    </svg>
  </span>
);

export const HubLogo = ({ className = "" }: { className?: string }) => (
  <Image
    alt=""
    className={`block shrink-0 rounded-(--radius-icon) shadow-(--shadow-icon) ${className}`}
    height={48}
    priority
    src="/logo.svg"
    unoptimized
    width={48}
  />
);
