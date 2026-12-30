import { DotColumn } from "@/components/dotfiles-tab";
import { NoSuch } from "@/components/no-such";
import { hrefOf } from "@/lib/route";

/** The picture of a prompt with what changes it beside it, or under it on a phone. */
export const STAGE =
  "edge rounded-frame grid min-w-0 overflow-hidden @3xl:min-h-94 @3xl:grid-cols-[minmax(0,1fr)_16.5rem]";

/**
 * What a set holds, with its machines and its versions beside it. Under it, on a phone, they wait for
 * what carries `data-coming` in it, since they would move once that has its height.
 */
export const BESIDE =
  "dot-beside grid min-w-0 items-start gap-x-12 gap-y-8 @3xl:grid-cols-[minmax(0,1fr)_16.5rem]";

export const SET_CARD =
  "edge rounded-frame relative flex min-w-0 flex-col overflow-hidden";

/** The room of one control of a prompt. */
export const PART_ROW = "flex h-9 pointer-coarse:h-11 items-center gap-3";

/** What an address that names no files of this hub shows, or ones that a person did not start. */
export const NoSuchSet = ({ isNew = false }: { isNew?: boolean }) => (
  <DotColumn>
    <NoSuch
      list={{ href: hrefOf({ kind: "setups" }), label: "See all setups" }}
      title={isNew ? "New files" : "No such files"}
    >
      {isNew
        ? "There is nothing here that is not saved."
        : "This hub keeps no files at this address."}
    </NoSuch>
  </DotColumn>
);
