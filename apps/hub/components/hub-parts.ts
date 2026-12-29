import { Ask, FocusNext } from "@/components/actions";
import {
  ACTION,
  EmptyCard,
  PRIMARY,
  QUIET_LINK,
  Section,
  SMALL_ACTION,
  SMALL_ACTION_LINK,
  UNDERLINED_LINK,
} from "@/components/frame";
import { ChevronIcon, TickMark } from "@/components/icons";
import { TEXT_LINK } from "@/components/list";
import { Refusal, RunMark, SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { RoleText } from "@/components/role";
import { Word } from "@/components/skeleton-parts";
import { Away } from "@/components/standing";
import { UpdateAction } from "@/components/update-action";
import { newestRun } from "@/lib/activity";
import { askOnce } from "@/lib/ask-once";
import { followRun } from "@/lib/follow-run";
import { DOCS } from "@/lib/integrations";
import { RoleContext } from "@/lib/my-role";
import { jsonIn, opPath, settle } from "@/lib/ops";
import { may } from "@/lib/roles";
import { hrefOf } from "@/lib/route";
import { markSignedOut, until } from "@/lib/store";
import { WAIT_MS } from "@/lib/wait";

/**
 * What a page with code of its own uses of the hub's components, addresses and stores, handed to that
 * code once it has loaded. Such a page imports none of these itself. The build folds the files every
 * page loads into one another, and it cannot do that to a file which later code imports as well, so
 * each such file makes every other page bigger. A plain file such as `lib/count.ts` costs little and
 * is imported as usual. `test/storage-code.test.ts` has the list for Storage.
 */
export const HUB_PARTS = {
  ACTION,
  Ask,
  Away,
  ChevronIcon,
  Clipped,
  DOCS,
  EmptyCard,
  FocusNext,
  PRIMARY,
  PageLink,
  QUIET_LINK,
  Refusal,
  RoleContext,
  RoleText,
  RunMark,
  SMALL_ACTION,
  SMALL_ACTION_LINK,
  Section,
  SeverityMark,
  TEXT_LINK,
  TickMark,
  UNDERLINED_LINK,
  UpdateAction,
  WAIT_MS,
  Word,
  askOnce,
  followRun,
  hrefOf,
  jsonIn,
  markSignedOut,
  may,
  newestRun,
  opPath,
  settle,
  until,
};

export type HubParts = typeof HUB_PARTS;
