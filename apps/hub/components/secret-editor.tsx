"use client";

import { useId, useRef, useState } from "react";
import type { ClipboardEvent } from "react";

import { ARRIVE, FIELD } from "@/components/form";
import { QUIET_LINK, TAP } from "@/components/frame";
import { CloseIcon } from "@/components/icons";
import { entriesIn, nameProblem, valueProblem } from "@/lib/env-file";
import type { Entry } from "@/lib/env-file";
import { checkedRows, problemIn } from "@/lib/secret-rows";
import type { Row } from "@/lib/secret-rows";

const MANY_LINES = valueProblem("\n") ?? null;

const nameBeside = (field: HTMLInputElement | undefined) =>
  field?.closest("li")?.querySelector("input");

const openField = (field: HTMLInputElement) => {
  const name = nameBeside(field);

  (name?.value === "" ? name : field).focus();
};

/**
 * The rows of new secrets. A value lives in its field alone and never in React's state, so it is gone
 * with the field once it is written: `typedIn` reads it there, and one pasted waits in `coming` only
 * until its field is on the page. `offer` puts in an empty row for each name, in place of the rows it
 * offered before that nobody filled in, and `more` adds to those. `holds` says whether any has a value, and `filled` gives the secrets that have a value, or null once it has
 * put the focus on one a machine would refuse.
 */
export const useRows = () => {
  const [rows, setRows] = useState<readonly Row[]>([]);
  const last = useRef(0);
  const fields = useRef(new Map<number, HTMLInputElement>());
  const coming = useRef(new Map<number, string>());
  const wanted = useRef<number | null>(null);
  const offered = useRef<ReadonlySet<string>>(new Set());
  const [full, setFull] = useState<ReadonlySet<number>>(new Set());

  const rowOf = ({ name, value }: Entry) => {
    last.current += 1;

    const id = last.current;
    const bad = value === "" ? null : (valueProblem(value) ?? null);

    if (value !== "" && bad === null) {
      coming.current.set(id, value);
    }

    return {
      problems: {
        name: name === "" ? null : (nameProblem(name) ?? null),
        value: bad,
      },
      id,
      name,
    } satisfies Row;
  };

  const typedIn = (id: number) => fields.current.get(id)?.value ?? "";

  const isGiven = ({ id, problems }: Row) =>
    typedIn(id) !== "" || problems.value !== null;

  const focus = (id: number, place: "name" | "value") => {
    const field = fields.current.get(id);

    (place === "name" ? nameBeside(field) : field)?.focus();
  };

  return {
    add: (name = "") => {
      const row = rowOf({ name, value: "" });

      wanted.current = row.id;
      setRows((before) => [...before, row]);
    },
    attach: (id: number, field: HTMLInputElement | null) => {
      if (field === null) {
        fields.current.delete(id);

        return;
      }

      fields.current.set(id, field);

      const value = coming.current.get(id);

      if (value !== undefined) {
        field.value = value;
        coming.current.delete(id);
      }

      if (wanted.current === id) {
        wanted.current = null;
        openField(field);
      }
    },
    change: (id: number, over: Partial<Row>) => {
      setRows((before) =>
        before.map((row) => (row.id === id ? { ...row, ...over } : row))
      );
    },
    clear: () => {
      setRows([]);
    },
    drop: (id: number) => {
      setRows((before) => before.filter((row) => row.id !== id));
    },
    takeOff: (id: number) => {
      const row = fields.current.get(id)?.closest("li");

      (row?.nextElementSibling ?? row?.previousElementSibling)
        ?.querySelector("button")
        ?.focus();
      setRows((before) => before.filter((each) => each.id !== id));
    },
    filled: () => {
      const checked = checkedRows(rows.filter(isGiven), typedIn);

      const bad = checked.find((row) => problemIn(row) !== null);

      if (bad === undefined) {
        return checked.map(({ id, name }) => ({ name, value: typedIn(id) }));
      }

      const now = new Map(checked.map((row) => [row.id, row]));

      setRows(rows.map((row) => now.get(row.id) ?? row));
      focus(bad.id, problemIn(bad) ?? "name");

      return null;
    },
    more: (names: readonly string[]) => {
      const added = names.map((name) => rowOf({ name, value: "" }));

      wanted.current = added[0]?.id ?? null;
      offered.current = new Set([...offered.current, ...names]);
      setRows((before) => [...before, ...added]);
    },
    offer: (names: readonly string[]) => {
      const before = offered.current;

      const kept = rows.filter((row) => isGiven(row) || !before.has(row.name));

      const there = new Set(kept.map(({ name }) => name));

      offered.current = new Set(names);
      setRows([
        ...kept,
        ...names.flatMap((name) =>
          there.has(name) ? [] : [rowOf({ name, value: "" })]
        ),
      ]);
    },
    note: (id: number, isFull: boolean) => {
      setFull((before) => {
        if (before.has(id) === isFull) {
          return before;
        }

        return new Set(
          isFull ? [...before, id] : [...before].filter((each) => each !== id)
        );
      });
    },
    paste: (into: number, entries: readonly Entry[]) => {
      const pasted = new Set(entries.map(({ name }) => name));

      const isSpent = (row: Row) =>
        row.name === "" &&
        (row.id === into ? typedIn(into) === "" : !isGiven(row));

      const kept = rows.filter((row) => !pasted.has(row.name) && !isSpent(row));

      const added = entries.map(rowOf);

      setRows([...kept, ...added]);
      setFull(
        new Set([
          ...full,
          ...added.flatMap(({ id }) => (coming.current.has(id) ? [id] : [])),
        ])
      );
    },
    set: setRows,
    holds: rows.some(
      ({ id, problems }) => full.has(id) || problems.value !== null
    ),
    focus,
    rows,
    typedIn,
  };
};

export type Rows = ReturnType<typeof useRows>;

const ROUND = `text-muted hover:text-fg hover:bg-fg/8 grid size-(--control) shrink-0 cursor-pointer place-items-center rounded-full transition-[color,background-color] duration-(--speed-quick) disabled:cursor-default disabled:opacity-50 ${TAP}`;

interface PlaceProps {
  attach?: (field: HTMLInputElement | null) => void;
  busy: boolean;
  first: boolean;
  label: string;
  onChange: (typed: string) => void;
  onPaste: (event: ClipboardEvent<HTMLInputElement>) => void;
  placeholder?: string;
  problem: string | null;
  type: "password" | "text";
  value?: string;
}

const Place = ({
  attach,
  busy,
  first,
  label,
  onChange,
  problem,
  type,
  ...field
}: PlaceProps) => {
  const id = useId();
  const invalid = problem !== null;

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label className={first ? "text-muted text-sm" : "sr-only"} htmlFor={id}>
        {label}
      </label>
      <input
        {...field}
        aria-describedby={invalid ? `${id}-note` : undefined}
        aria-invalid={invalid}
        autoCapitalize="none"
        autoComplete={type === "password" ? "new-password" : "off"}
        className={FIELD}
        id={id}
        onChange={({ target }) => {
          onChange(target.value);
        }}
        readOnly={busy}
        ref={attach}
        spellCheck={false}
        type={type}
      />
      {invalid ? (
        <p className="text-fg text-xs" id={`${id}-note`}>
          {problem}
        </p>
      ) : null}
    </div>
  );
};

interface FieldsProps {
  busy: boolean;
  first: boolean;
  row: Row;
  rows: Rows;
  shown: boolean;
}

const Fields = ({ busy, first, row, rows, shown }: FieldsProps) => {
  const { id, name, problems } = row;

  const read = (
    event: ClipboardEvent<HTMLInputElement>,
    into: "name" | "value"
  ) => {
    const text = event.clipboardData.getData("text").trim();
    const many = /[\r\n]/u.test(text);
    const entries = into === "name" || many ? entriesIn(text) : null;

    if (busy || (entries === null && !many)) {
      return;
    }

    event.preventDefault();

    if (entries === null) {
      rows.change(id, { problems: { ...problems, value: MANY_LINES } });
    } else {
      rows.paste(id, entries);
    }
  };

  return (
    <li
      className={`grid grid-cols-[minmax(0,1fr)_2.25rem] items-start gap-x-2 gap-y-2 *:first:col-span-full @xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_2.25rem] @xl:*:first:col-span-1 ${ARRIVE}`}
    >
      <Place
        busy={busy}
        first={first}
        label="Name"
        onChange={(typed) => {
          rows.change(id, {
            name: typed.trim(),
            problems: { ...problems, name: null },
          });
        }}
        onPaste={(event) => {
          read(event, "name");
        }}
        placeholder="DATABASE_URL"
        problem={problems.name}
        type="text"
        value={name}
      />
      <Place
        attach={(field) => {
          rows.attach(id, field);
        }}
        busy={busy}
        first={first}
        label="Value"
        onChange={(typed) => {
          rows.note(id, typed !== "");

          if (problems.value !== null) {
            rows.change(id, { problems: { ...problems, value: null } });
          }
        }}
        onPaste={(event) => {
          read(event, "value");
        }}
        problem={problems.value}
        type={shown ? "text" : "password"}
      />
      <button
        aria-label={name === "" ? "Take this row off" : `Take ${name} off`}
        className={`${ROUND} ${first ? "mt-6" : ""}`}
        disabled={busy}
        onClick={() => {
          rows.takeOff(id);
        }}
        type="button"
      >
        <CloseIcon className="size-3.5" />
      </button>
    </li>
  );
};

/** The rows of new secrets, each a name and a value, any of which takes a whole `.env` at once. */
export const SecretEditor = ({ busy, rows }: { busy: boolean; rows: Rows }) => {
  const [shown, setShown] = useState(false);

  return (
    <div className="border-line flex flex-col gap-4 border-t p-4 first:border-t-0">
      <ul className="flex flex-col gap-4 @xl:gap-2">
        {rows.rows.map((row, index) => (
          <Fields
            busy={busy}
            first={index === 0}
            key={row.id}
            row={row}
            rows={rows}
            shown={shown}
          />
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <button
          className={`${QUIET_LINK} cursor-pointer`}
          disabled={busy}
          onClick={() => {
            rows.add();
          }}
          type="button"
        >
          Add another
        </button>
        <button
          aria-pressed={shown}
          className={`${QUIET_LINK} cursor-pointer`}
          onClick={() => {
            setShown(!shown);
          }}
          type="button"
        >
          {shown ? "Hide values" : "Show values"}
        </button>
      </div>
    </div>
  );
};
