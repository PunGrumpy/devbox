import { Command } from "@/components/command";
import { DocsLink } from "@/components/docs-link";
import type { HelpAsked } from "@/components/help-code";
import { helpPart } from "@/components/help-part";
import { Later } from "@/components/later";
import { SeverityMark } from "@/components/mark";
import { STORE_KEY_COMMAND } from "@/lib/notice-places";

const LENT = {
  Command,
  DocsLink,
  SeverityMark,
  storeKeyCommand: STORE_KEY_COMMAND,
};

/** What to do about something that most visitors never meet, once those words are here. */
export const Help = (asked: HelpAsked) => (
  <Later
    coming={null}
    name="What to do"
    part={helpPart}
    props={{ ...asked, lent: LENT }}
  />
);
