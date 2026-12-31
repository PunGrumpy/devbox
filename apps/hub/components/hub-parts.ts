import { Accounts } from "@/components/accounts";
import { Ask, FocusNext, RunOn, UntrustedNote } from "@/components/actions";
import { HostMark } from "@/components/agent-place";
import { IconTile } from "@/components/brand";
import { SignInFirst } from "@/components/factory-sign-in";
import {
  ACTION,
  BusyLabel,
  CARD,
  CardFoot,
  EmptyCard,
  Frame,
  PANEL,
  PILL,
  PRIMARY,
  QUIET_LINK,
  Section,
  SMALL_ACTION,
  SMALL_ACTION_LINK,
  UNDERLINED_LINK,
} from "@/components/frame";
import {
  ChevronIcon,
  CloseIcon,
  LinkOutIcon,
  PlusIcon,
  PullRequestIcon,
  SearchIcon,
  TickMark,
} from "@/components/icons";
import {
  ListBar,
  NoneShown,
  TabRow,
  TEXT_LINK,
  ToolSearch,
} from "@/components/list";
import { Logo } from "@/components/logo";
import { AgentMark, Refusal, RunMark, SeverityMark } from "@/components/mark";
import { MoreMenu } from "@/components/more-menu";
import { OwnerPicture } from "@/components/owner-picture";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { RoleText } from "@/components/role";
import { RunLog } from "@/components/run-log";
import { Select } from "@/components/select";
import { ShowAll } from "@/components/show-all";
import { Word } from "@/components/skeleton-parts";
import { Away } from "@/components/standing";
import { Tip } from "@/components/tip";
import { UpdateAction } from "@/components/update-action";
import { HUB_ACTIONS } from "@/lib/actions";
import { newestRun } from "@/lib/activity";
import { appOf } from "@/lib/agents";
import { askOnce } from "@/lib/ask-once";
import { askSkills } from "@/lib/ask-skills";
import { boardSilence, requestBoard } from "@/lib/board";
import { isByKey } from "@/lib/by-key";
import { isOver, isTakenElsewhere, keyOf } from "@/lib/chords";
import {
  FACTORY_KEYS,
  floorPreference,
  labelsPreference,
  motionPreference,
} from "@/lib/factory-view";
import { followRun } from "@/lib/follow-run";
import { DOCS } from "@/lib/integrations";
import { createListStore } from "@/lib/list-store";
import { monogramOf } from "@/lib/marks";
import { RoleContext } from "@/lib/my-role";
import { jsonIn, opPath, settle } from "@/lib/ops";
import { goneFocus } from "@/lib/page-focus";
import { createPart } from "@/lib/part";
import { may } from "@/lib/roles";
import { hrefOf, router } from "@/lib/route";
import { markSignedOut, until } from "@/lib/store";
import { themePreference } from "@/lib/view";
import { WAIT_MS } from "@/lib/wait";

/**
 * What a page with code of its own uses of the hub's components, addresses and stores, handed to that
 * code once it has loaded. Such a page imports none of these itself. The build folds the files every
 * page loads into one another, and it cannot do that to a file which later code imports as well, so
 * each such file makes every other page bigger. A plain file such as `lib/count.ts` costs little and
 * is imported as usual. `test/factory-code.test.ts` and `test/storage-code.test.ts` have the lists.
 */
export const HUB_PARTS = {
  ACTION,
  Accounts,
  AgentMark,
  Ask,
  Away,
  BusyLabel,
  CARD,
  CardFoot,
  ChevronIcon,
  Clipped,
  CloseIcon,
  DOCS,
  EmptyCard,
  FACTORY_KEYS,
  FocusNext,
  Frame,
  HUB_ACTIONS,
  HostMark,
  IconTile,
  LinkOutIcon,
  ListBar,
  Logo,
  MoreMenu,
  NoneShown,
  OwnerPicture,
  PANEL,
  PILL,
  PRIMARY,
  PageLink,
  PlusIcon,
  PullRequestIcon,
  QUIET_LINK,
  Refusal,
  RoleContext,
  RoleText,
  RunLog,
  RunMark,
  RunOn,
  SMALL_ACTION,
  SMALL_ACTION_LINK,
  SearchIcon,
  Section,
  Select,
  SeverityMark,
  ShowAll,
  SignInFirst,
  TEXT_LINK,
  TabRow,
  TickMark,
  Tip,
  ToolSearch,
  UNDERLINED_LINK,
  UntrustedNote,
  UpdateAction,
  WAIT_MS,
  Word,
  appOf,
  askOnce,
  askSkills,
  boardSilence,
  createListStore,
  createPart,
  floorPreference,
  followRun,
  goneFocus,
  hrefOf,
  isByKey,
  isOver,
  isTakenElsewhere,
  jsonIn,
  keyOf,
  labelsPreference,
  markSignedOut,
  may,
  monogramOf,
  motionPreference,
  newestRun,
  opPath,
  requestBoard,
  router,
  settle,
  themePreference,
  until,
};

export type HubParts = typeof HUB_PARTS;
