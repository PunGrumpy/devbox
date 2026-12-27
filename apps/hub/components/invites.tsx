"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { Ref } from "react";

import { Ask, useAnchor, useFocusBack } from "@/components/actions";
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
  leftText,
  requestInvite,
  requestWithdrawal,
} from "@/lib/invites";
import type { Invite } from "@/lib/invites";
import { madeInvitesStore } from "@/lib/made-invites";
import type { MadeLink } from "@/lib/made-invites";
import { ROLE_ABOUT, ROLE_LABEL, ROLE_OPTIONS, roleNamed } from "@/lib/roles";
import type { Role } from "@/lib/roles";

const inviteAndCopy = async (invited: string, role: Role) => {
  const asking = requestInvite(invited, role);

  const linkOf = async () => {
    const outcome = await asking;

    return outcome.ok ? outcome.value.link : null;
  };

  const [outcome, copied] = await Promise.all([asking, copyComing(linkOf())]);

  if (outcome.ok) {
    madeInvitesStore.add({ ...outcome.value, copied });
  }

  return outcome;
};

export type InviteOutcome = Awaited<
  ReturnType<typeof inviteAndCopy | typeof requestWithdrawal>
>;

const UNREAD = "Type a GitHub login, such as octocat, or an email.";

const OWNER_BY_EMAIL =
  "Name an owner by their GitHub login. Whoever opens the link of an email gets in.";

const problemOf = (typed: string, role: Role) => {
  const invited = inviteeIn(typed);

  if (invited === null) {
    return UNREAD;
  }

  return role === "owner" && isEmail(invited) ? OWNER_BY_EMAIL : null;
};

interface InviteFormProps {
  onEdit: () => void;
  onSettled: (outcome: InviteOutcome, about: null) => Promise<void>;
  refusal: string | null;
}

/** The first row of the list: who to invite, what they may do, and the press that copies their link. */
export const InviteForm = ({ onEdit, onSettled, refusal }: InviteFormProps) => {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [phase, setPhase] = useState<"idle" | "sending">("idle");
  const [problem, setProblem] = useState<string | null>(null);
  const [invited, setInvited] = useState<string | null>(null);
  const sending = phase === "sending";
  const said = problem ?? refusal;

  const invite = async () => {
    const who = inviteeIn(typed);
    const wrong = problemOf(typed, role);
    setProblem(wrong);

    if (who === null || wrong !== null) {
      input.current?.focus();

      return;
    }

    setPhase("sending");
    const outcome = await inviteAndCopy(who, role);
    await onSettled(outcome, null);
    setPhase("idle");

    if (outcome.ok) {
      setTyped("");
      setInvited(outcome.value.for);
    }

    input.current?.focus();
  };

  const edited = () => {
    setProblem(null);
    setInvited(null);
    onEdit();
  };

  const note = () => {
    if (said !== null) {
      return <Refusal>{said}</Refusal>;
    }

    return invited === null
      ? ROLE_ABOUT[role]
      : `${invited} is invited. The link is below.`;
  };

  return (
    <li>
      <form
        aria-label="Invite somebody"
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

const linkText = ({ copied, for: invited }: MadeLink) => {
  const who = isEmail(invited)
    ? "Whoever opens it first gets in"
    : `Only ${invited} can use it`;

  return `${copied ? "Copied. " : "Copy it now. "}${who}, once. The hub will not show it again.`;
};

interface InviteLinkProps {
  copyRef: Ref<HTMLButtonElement>;
  made: MadeLink;
}

const InviteLink = ({ copyRef, made }: InviteLinkProps) => (
  <div className={`flex flex-col gap-2 pb-1 ${ARRIVE}`}>
    <Command
      copyRef={copyRef}
      label={`Copy the link for ${made.for}`}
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
  made: MadeLink | null;
  now: number;
  onSettled: (outcome: InviteOutcome) => Promise<void>;
  refusal: string | null;
}

const MARK = (
  <span className="edge text-muted grid size-7 shrink-0 place-items-center rounded-full">
    <Outline className="size-4" name="user" />
  </span>
);

/** Somebody invited who has not come yet, with the link while this tab has it. */
export const InviteRow = ({
  invite,
  made,
  now,
  onSettled,
  refusal,
}: InviteRowProps) => {
  const [asking, setAsking] = useState(false);
  const [doing, setDoing] = useState<"renew" | "withdraw" | null>(null);
  const { attach, element, ref } = useAnchor();
  const renew = useRef<HTMLButtonElement>(null);
  const copy = useRef<HTMLButtonElement>(null);
  const sending = doing !== null;

  useFocusBack(ref, asking || doing === "withdraw");
  useFocusBack(renew, made !== null);

  useEffect(() => {
    if (made !== null && doing === "renew") {
      copy.current?.focus({ preventScroll: true });
    }
  }, [doing, made]);

  const makeAnother = async () => {
    setDoing("renew");
    const outcome = await inviteAndCopy(invite.for, invite.role);
    await onSettled(outcome);
    setDoing(null);
  };

  const withdraw = async () => {
    setAsking(false);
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
        made === null ? undefined : <InviteLink copyRef={copy} made={made} />
      }
      name={invite.for}
    >
      <span className="mr-2">{ROLE_LABEL[invite.role]}</span>
      {made === null ? (
        <button
          aria-busy={doing === "renew"}
          aria-label={`Copy a new link for ${invite.for}`}
          className={SMALL_ACTION}
          disabled={sending}
          onClick={() => {
            void makeAnother();
          }}
          ref={renew}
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
        aria-expanded={asking}
        aria-label={`Withdraw the invite for ${invite.for}`}
        className={SMALL_QUIET}
        disabled={sending}
        onClick={() => {
          setAsking((was) => !was);
        }}
        ref={attach}
        type="button"
      >
        <BusyLabel
          busy={doing === "withdraw"}
          idle="Withdraw"
          working="Ending…"
        />
      </button>
      <Ask
        anchor={element}
        confirmLabel="Withdraw"
        message={`The link for ${invite.for} stops working.`}
        onCancel={() => {
          setAsking(false);
        }}
        onConfirm={() => {
          void withdraw();
        }}
        open={asking}
        sending={sending}
      />
    </Setting>
  );
};
