"use client";

import { useAsyncOptions } from "@ui-sdk/react/async-options";
import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteLabel,
  AutocompleteList,
} from "@ui-sdk/react/autocomplete";
import { useState } from "react";

import { POPUP, POPUP_ITEM } from "@/components/frame";
import { CheckIcon, SearchIcon } from "@/components/icons";
import { Clipped } from "@/components/popover";
import {
  addedWords,
  addWords,
  installsWords,
  NOT_ANSWERING,
  noMatchWords,
  SEARCH_CHARS,
  SEARCH_PAUSE_MS,
  SearchFailedError,
  SEARCHING,
  searchSkills,
  typedRef,
} from "@/lib/skill-search";
import type { FoundSkill } from "@/lib/skill-search";
import { covers, refWords, repoOf, skillOf, skillRefOf } from "@/lib/skills";
import type { SkillRef } from "@/lib/skills";
import { markSignedOut } from "@/lib/store";

const TYPED = "typed:";

const ROW = `${POPUP_ITEM} grid-cols-[minmax(0,1fr)_auto_0.875rem]`;

const NOTE = "text-sm text-muted px-3 py-2";

interface ResultProps {
  found: FoundSkill;
  ticked: boolean;
}

const Result = ({ found, ticked }: ResultProps) => (
  <AutocompleteItem
    className={ROW}
    label={refWords(found.ref)}
    value={found.ref}
  >
    <Clipped>
      <span className="text-fg">{skillOf(found.ref) ?? "Every skill"}</span>{" "}
      <span className="text-muted">{repoOf(found.ref)}</span>
    </Clipped>
    <span className="text-muted text-xs tabular-nums">
      {installsWords(found.installs)}
    </span>
    {ticked ? (
      <CheckIcon aria-label="Added" className="text-muted size-3.5" />
    ) : (
      <span />
    )}
  </AutocompleteItem>
);

interface SkillSearchProps {
  /** Whether the row's end says how many refs are chosen. */
  counted: boolean;
  on: readonly SkillRef[];
  /** Runs with a ref picked that `on` does not cover yet. */
  onAdd: (ref: SkillRef) => void;
}

/**
 * The row that finds skills on skills.sh through the hub, or takes a ref typed in full, which it
 * offers first and adds even while skills.sh is not answering. Picking a result adds its ref,
 * empties the field and keeps focus in it. The row's end says how many refs are chosen when it
 * is `counted`, or what was just added until the next keystroke.
 */
export const SkillSearch = ({ counted, on, onAdd }: SkillSearchProps) => {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState("");
  const [row, setRow] = useState<HTMLElement | null>(null);

  const search = useAsyncOptions(
    async (query, { signal }) => {
      try {
        return await searchSkills(query, signal);
      } catch (error) {
        if (error instanceof SearchFailedError && error.signedOut) {
          markSignedOut();
        }

        throw error;
      }
    },
    { debounce: SEARCH_PAUSE_MS, minLength: SEARCH_CHARS.min }
  );

  const typed = typedRef(text);
  const searched = text.trim().length >= SEARCH_CHARS.min;
  const current = search.query.trim() === text.trim();
  const results = current && search.status === "idle" ? search.items : [];

  const note = () => {
    if (!searched) {
      return null;
    }

    if (search.status === "error") {
      return NOT_ANSWERING;
    }

    if (search.status === "loading" || !current) {
      return SEARCHING;
    }

    return results.length === 0 ? noMatchWords(text) : null;
  };

  const shown = note();

  const pick = (value: string) => {
    const ref = skillRefOf(
      value.startsWith(TYPED) ? value.slice(TYPED.length) : value
    );

    setText("");
    search.setQuery("");

    if (ref === null) {
      return;
    }

    if (!covers(on, ref)) {
      onAdd(ref);
    }

    setSaid(addedWords(ref));
  };

  return (
    <Autocomplete
      autoHighlight
      filter={false}
      onOpenChange={setOpen}
      onSubmit={(_value, { event }) => {
        event?.preventDefault();
      }}
      onValueChange={(value, details) => {
        if (details.reason === "item-press") {
          pick(details.item?.value ?? value);

          return;
        }

        if (details.reason === "list-navigation") {
          return;
        }

        setText(value);
        setSaid("");
        search.setQuery(value);
      }}
      open={open && (typed !== null || searched)}
      status={search.status}
      value={text}
    >
      <div
        className="text-muted focus-within:text-muted flex h-10 items-center gap-3 px-4 transition-[box-shadow,color] duration-(--speed-quick) ease-(--ease-out) focus-within:shadow-[inset_0_-1px_0_var(--focus)] motion-reduce:transition-none"
        ref={setRow}
      >
        <SearchIcon className="size-3.5 shrink-0" />
        <AutocompleteLabel className="sr-only">Find a skill</AutocompleteLabel>
        <AutocompleteInput
          className="text-fg placeholder:text-muted h-full min-w-24 flex-1 bg-transparent text-sm outline-none [&::-webkit-search-cancel-button]:appearance-none"
          placeholder="Find a skill, or name owner/repo"
          type="search"
        />
        <p
          aria-live="polite"
          className="text-muted max-w-[55%] text-sm empty:hidden"
        >
          {said === "" ? null : <Clipped>{said}</Clipped>}
        </p>
        {counted && said === "" && on.length > 0 ? (
          <span className="text-xs whitespace-nowrap tabular-nums">
            {on.length} chosen
          </span>
        ) : null}
      </div>
      <AutocompleteContent
        align="start"
        anchor={row}
        className={POPUP}
        sideOffset={4}
      >
        <AutocompleteList>
          {typed === null ? null : (
            <AutocompleteItem
              className={ROW}
              label={addWords(typed)}
              value={`${TYPED}${typed}`}
            >
              <Clipped className="text-fg">{addWords(typed)}</Clipped>
              <span />
              {covers(on, typed) ? (
                <CheckIcon aria-label="Added" className="text-muted size-3.5" />
              ) : (
                <span />
              )}
            </AutocompleteItem>
          )}
          {results.map((found) => (
            <Result
              found={found}
              key={found.ref}
              ticked={covers(on, found.ref)}
            />
          ))}
        </AutocompleteList>
        {shown === null ? null : <p className={NOTE}>{shown}</p>}
      </AutocompleteContent>
    </Autocomplete>
  );
};
