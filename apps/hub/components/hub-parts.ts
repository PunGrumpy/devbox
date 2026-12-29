import { Accounts } from "@/components/accounts";
import { HostMark } from "@/components/agent-place";
import { IconTile } from "@/components/brand";
import { SignInFirst } from "@/components/factory-sign-in";
import {
  PRIMARY,
  QUIET_LINK,
  SMALL_ACTION,
  SMALL_ACTION_LINK,
} from "@/components/frame";
import {
  ChevronIcon,
  CloseIcon,
  LinkOutIcon,
  PullRequestIcon,
  TerminalIcon,
} from "@/components/icons";
import { NoneShown, TabRow, TEXT_LINK, ToolSearch } from "@/components/list";
import { Logo } from "@/components/logo";
import { AgentMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Tip } from "@/components/tip";
import { boardSilence, requestBoard } from "@/lib/board";
import { isTakenElsewhere, keyOf } from "@/lib/chords";
import { FACTORY_KEYS, floorPreference } from "@/lib/factory-view";
import { goneFocus } from "@/lib/page-focus";
import { createPart } from "@/lib/part";
import { hrefOf, router } from "@/lib/route";
import { markSignedOut } from "@/lib/store";
import { themePreference } from "@/lib/view";

/**
 * What the Factory page uses of the hub's components, addresses and stores, handed to its code once
 * that has loaded. The page imports none of these itself. The build folds the files every page loads
 * into one another, and it cannot do that to a file which later code imports as well, so each such
 * file makes every other page bigger. A plain file such as `lib/agents.ts` costs little and is
 * imported as usual. `test/factory-code.test.ts` has the list.
 */
export const HUB_PARTS = {
  Accounts,
  AgentMark,
  ChevronIcon,
  CloseIcon,
  FACTORY_KEYS,
  HostMark,
  IconTile,
  LinkOutIcon,
  Logo,
  NoneShown,
  PRIMARY,
  PageLink,
  PullRequestIcon,
  QUIET_LINK,
  SMALL_ACTION,
  SMALL_ACTION_LINK,
  SignInFirst,
  TEXT_LINK,
  TabRow,
  TerminalIcon,
  Tip,
  ToolSearch,
  boardSilence,
  createPart,
  floorPreference,
  goneFocus,
  hrefOf,
  isTakenElsewhere,
  keyOf,
  markSignedOut,
  requestBoard,
  router,
  themePreference,
};

export type HubParts = typeof HUB_PARTS;
