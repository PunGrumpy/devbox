"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { Ref } from "react";
import { z } from "zod";

import { Ask, useAnchor, useFocusNext } from "@/components/actions";
import { Command } from "@/components/command";
import { ARRIVE, FIELD } from "@/components/form";
import {
  BusyLabel,
  PRIMARY,
  SMALL_ACTION,
  SMALL_QUIET,
} from "@/components/frame";
import { Outline } from "@/components/icons";
import { Refusal } from "@/components/mark";
import { Select } from "@/components/select";
import { Setting } from "@/components/setting";
import { TOOL_SELECT } from "@/components/tab-parts";
import { copyComing } from "@/lib/clipboard";
import {
  inviteeIn,
  isEmail,
  isInvited,
  leftText,
  ranOut,
  requestInvite,
  requestWithdrawal,
} from "@/lib/invites";
import type { Invite } from "@/lib/invites";
import { carry, createKept, createMemory, useKeptWords } from "@/lib/kept";
import { linkOf, madeInvitesStore } from "@/lib/made-invites";
import type { MadeLink } from "@/lib/made-invites";
import { catchFocus, isFocusLost } from "@/lib/page-focus";
import {
  ROLE_ABOUT,
  ROLE_LABEL,
  ROLE_OPTIONS,
  roleNamed,
  ROLES,
} from "@/lib/roles";
import type { Role } from "@/lib/roles";
import { getNow } from "@/lib/store";

const inviteAndCopy = async (invited: string, role: Role) => {
  const keep = madeInvitesStore.begin();
  const asking = requestInvite(invited, role);

  const linkComing = async () => {
    const outcome = await asking;

    return outcome.ok ? outcome.value.link : null;
  };

  const [outcome, copied] = await Promise.all([
    asking,
    copyComing(linkComing()),
  ]);

  if (!outcome.ok) {
    return outcome;
  }

  keep(outcome.value, copied);

  return { ...outcome, value: { ...outcome.value, copied } };
};

export type InviteOutcome = Awaited<
  ReturnType<typeof inviteAndCopy | typeof requestWithdrawal>
>;

const UNREAD = "Type a GitHub login, such as octocat, or an email.";

const OWNER_BY_EMAIL =
  "Name an owner by their GitHub login. Whoever opens the link of an email gets in.";

const problemOf = (typed: string, role: Role, invites: readonly Invite[]) => {
  const invited = inviteeIn(typed);

  if (invited === null) {
    return UNREAD;
  }

  if (isInvited(invited, invites, getNow())) {
    return `${invited} is invited already. Withdraw that invite below to make another.`;
  }

  return role === "owner" && isEmail(invited) ? OWNER_BY_EMAIL : null;
};

const useKeptRole = createKept(
  carry(createMemory<Role>(), "role", z.enum(ROLES))
);

const NOTED = {
  held: ", and the link is copied. It is below too.",
  none: ". The link is below.",
  refused: ", but your browser did not copy the link. Copy it below.",
};

/** What came of a copy, for the row that shows the link. */
export interface Copying {
  readonly copied: boolean;
  readonly id: string;
}

interface InviteFormProps {
  invites: readonly Invite[];
  links: readonly MadeLink[];
  onEdit: () => void;
  onMade: (made: Copying) => void;
  onSettled: (outcome: InviteOutcome, about: null) => Promise<void>;
  refusal: string | null;
}

const FORM = "Invite somebody";

/** The first row of the list: who to invite, what they may do, and the press that copies their link. */
export const InviteForm = ({
  invites,
  links,
  onEdit,
  onMade,
  onSettled,
  refusal,
}: InviteFormProps) => {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped, letGoOfTyped] = useKeptWords("invite", "");
  const [role, setRole, letGoOfRole] = useKeptRole("invite", "viewer");
  const [phase, setPhase] = useState<"idle" | "sending">("idle");
  const [isTried, setIsTried] = useState(false);
  const [madeId, setMadeId] = useState<string | null>(null);
  const sending = phase === "sending";
  const problem = isTried ? problemOf(typed, role, invites) : null;

  const said =
    problem === null || refusal === null
      ? (problem ?? refusal)
      : `${refusal} ${problem}`;

  const invite = async () => {
    const who = inviteeIn(typed);
    const isWrong = problemOf(typed, role, invites) !== null;
    setIsTried(isWrong);

    if (who === null || isWrong) {
      input.current?.focus();

      return;
    }

    setPhase("sending");
    const outcome = await inviteAndCopy(who, role);

    if (outcome.ok) {
      letGoOfTyped();
      letGoOfRole();
    }

    await onSettled(outcome, null);
    setPhase("idle");

    if (outcome.ok) {
      setTyped("");
      setMadeId(outcome.value.id);
      onMade(outcome.value);
    }

    if (isFocusLost()) {
      input.current?.focus({ preventScroll: true });
    }
  };

  const edited = () => {
    setIsTried(false);
    setMadeId(null);
    onEdit();
  };

  const note = () => {
    if (said !== null) {
      return <Refusal>{said}</Refusal>;
    }

    const row = invites.find(({ id: each }) => each === madeId);
    const made = row === undefined ? null : linkOf(row, links);

    return made === null
      ? ROLE_ABOUT[role]
      : `${made.for} is invited${NOTED[made.copy ?? "none"]}`;
  };

  return (
    <li>
      <form
        aria-label={FORM}
        className="flex flex-col gap-2 px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault();

          if (!sending) {
            void invite();
          }
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-[1_1_16rem]">
            <input
              aria-describedby={`${id}-note`}
              aria-invalid={said !== null}
              aria-label="GitHub login or email"
              autoCapitalize="none"
              autoComplete="off"
              className={FIELD}
              onChange={({ target }) => {
                setTyped(target.value);
                edited();
              }}
              placeholder="GitHub login or email"
              readOnly={sending}
              ref={input}
              spellCheck={false}
              value={typed}
            />
          </div>
          <Select
            className={TOOL_SELECT}
            disabled={sending}
            label="What they may do"
            labelShown={false}
            onChoose={(value) => {
              setRole((was) => roleNamed(value) ?? was);
              edited();
            }}
            options={ROLE_OPTIONS}
            value={role}
          />
          <button
            aria-busy={sending}
            className={PRIMARY}
            disabled={sending || typed.trim() === ""}
            type="submit"
          >
            <BusyLabel
              busy={sending}
              idle="Copy invite link"
              working="Making it…"
            />
          </button>
        </div>
        <div
          aria-live="polite"
          className="text-muted text-xs leading-normal wrap-anywhere"
          id={`${id}-note`}
        >
          {note()}
        </div>
      </form>
    </li>
  );
};

const COPIED = {
  held: "Copied. ",
  none: "",
  refused: "Your browser did not copy it. ",
};

const linkText = ({ copy, for: invited }: MadeLink) => {
  const who = isEmail(invited)
    ? "Whoever opens it first gets in"
    : `Only ${invited} can use it`;

  return `${COPIED[copy ?? "none"]}${who}, once. The hub will not show it again.`;
};

interface InviteLinkProps {
  copyRef: Ref<HTMLButtonElement>;
  isSelected: boolean;
  made: MadeLink;
}

const InviteLink = ({ copyRef, isSelected, made }: InviteLinkProps) => (
  <div className={`flex flex-col gap-2 pb-1 ${ARRIVE}`}>
    <Command
      copyRef={copyRef}
      isSelected={isSelected}
      label={`Copy the link for ${made.for}`}
      onCopy={(copied) => {
        madeInvitesStore.tellCopy(made.id, copied);
      }}
      text={made.link}
    />
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-muted flex-[1_1_12rem] text-xs leading-normal wrap-anywhere">
        {linkText(made)}
      </p>
      <button
        aria-label={`Done with the link for ${made.for}`}
        className={SMALL_ACTION}
        onClick={() => {
          madeInvitesStore.drop(made.id);
        }}
        type="button"
      >
        Done
      </button>
    </div>
  </div>
);

interface InviteRowProps {
  invite: Invite;
  /** The browser would not copy the link that was just made, so it waits here selected. */
  isUncopied: boolean;
  made: MadeLink | null;
  now: number;
  onMade: (made: Copying) => void;
  onSettled: (outcome: InviteOutcome) => Promise<void>;
  refusal: string | null;
}

type Doing = "renew" | "withdraw";

const MARK = (
  <span className="edge text-muted grid size-7 shrink-0 place-items-center rounded-full">
    <Outline className="size-4" name="user" />
  </span>
);

/** Somebody invited who has not come yet, with the link while this tab has it. */
export const InviteRow = ({
  invite,
  isUncopied,
  made,
  now,
  onMade,
  onSettled,
  refusal,
}: InviteRowProps) => {
  const [asking, setAsking] = useState<Doing | null>(null);
  const [doing, setDoing] = useState<Doing | null>(null);
  const withdrawal = useAnchor();
  const renewal = useAnchor();
  const copy = useRef<HTMLButtonElement>(null);
  const isRenewed = useRef(false);
  const sending = doing !== null;

  const isOver = ranOut(invite, now);

  useFocusNext(withdrawal.ref, asking === "withdraw" || doing === "withdraw");
  useFocusNext(
    renewal.ref,
    asking === "renew" || doing === "renew" || made !== null
  );

  useEffect(() => {
    if (made !== null && doing === "renew") {
      catchFocus(copy.current);
    }
  }, [doing, made]);

  useEffect(() => {
    if (made === null || !isUncopied) {
      return;
    }

    const isFromForm = !isRenewed.current;
    isRenewed.current = false;

    if (
      isFromForm &&
      document.activeElement?.closest(`[aria-label="${FORM}"]`)
    ) {
      copy.current?.focus({ preventScroll: true });
    } else {
      catchFocus(copy.current);
    }
  }, [isUncopied, made]);

  const makeAnother = async () => {
    setAsking(null);
    setDoing("renew");
    const outcome = await inviteAndCopy(invite.for, invite.role);
    await onSettled(outcome);

    if (outcome.ok) {
      isRenewed.current = !outcome.value.copied;
      onMade(outcome.value);
    }

    setDoing(null);
  };

  const withdraw = async () => {
    setAsking(null);
    setDoing("withdraw");
    const outcome = await requestWithdrawal(invite);

    if (outcome.ok) {
      madeInvitesStore.drop(invite.id);
    }

    await onSettled(outcome);
    setDoing(null);
  };

  return (
    <Setting
      about={
        <>
          {`Invited · ${leftText(invite.expiresAt, now)}`}
          {refusal === null ? null : (
            <span className="mt-1 block">
              <Refusal>{refusal}</Refusal>
            </span>
          )}
        </>
      }
      mark={MARK}
      more={
        made === null ? undefined : (
          <InviteLink copyRef={copy} isSelected={isUncopied} made={made} />
        )
      }
      name={invite.for}
    >
      <span className="mr-2">{ROLE_LABEL[invite.role]}</span>
      {made === null ? (
        <button
          aria-busy={doing === "renew"}
          aria-expanded={asking === "renew"}
          aria-label={`Copy a new link for ${invite.for}`}
          className={SMALL_ACTION}
          disabled={sending}
          onClick={() => {
            if (isOver) {
              void makeAnother();
            } else {
              setAsking((was) => (was === "renew" ? null : "renew"));
            }
          }}
          ref={renewal.attach}
          type="button"
        >
          <BusyLabel
            busy={doing === "renew"}
            idle="New link"
            working="Making…"
          />
        </button>
      ) : null}
      <button
        aria-busy={doing === "withdraw"}
        aria-expanded={asking === "withdraw"}
        aria-label={`Withdraw the invite for ${invite.for}`}
        className={SMALL_QUIET}
        disabled={sending}
        onClick={() => {
          setAsking((was) => (was === "withdraw" ? null : "withdraw"));
        }}
        ref={withdrawal.attach}
        type="button"
      >
        <BusyLabel
          busy={doing === "withdraw"}
          idle="Withdraw"
          working="Ending…"
        />
      </button>
      <Ask
        anchor={renewal.element}
        confirmLabel="New link"
        message={`The link made for ${invite.for} before stops working.`}
        onCancel={() => {
          setAsking(null);
        }}
        onConfirm={() => {
          void makeAnother();
        }}
        open={asking === "renew"}
        sending={sending}
      />
      <Ask
        anchor={withdrawal.element}
        confirmLabel="Withdraw"
        message={`The link for ${invite.for} stops working.`}
        onCancel={() => {
          setAsking(null);
        }}
        onConfirm={() => {
          void withdraw();
        }}
        open={asking === "withdraw"}
        sending={sending}
      />
    </Setting>
  );
};
