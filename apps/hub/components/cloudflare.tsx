"use client";

import { use, useId, useRef, useState } from "react";
import type { ReactNode } from "react";

import {
  ActionButton,
  ActionNotice,
  Ask,
  useAnchor,
  useFocusNext,
  useMachineAction,
} from "@/components/actions";
import { FIELD } from "@/components/form";
import {
  ACTION,
  BusyLabel,
  CARD,
  CardFoot,
  PRIMARY,
  Section,
} from "@/components/frame";
import { RoleText } from "@/components/role";
import { Select } from "@/components/select";
import {
  connectedSentence,
  HUB_ACTIONS,
  requestAction,
  requestConnect,
} from "@/lib/actions";
import type { ActionOutcome, ConnectRequest, Named } from "@/lib/actions";
import { AroundContext, phaseOf, useAddPhase } from "@/lib/around";
import { TOKEN_NOTE } from "@/lib/integrations";
import { hostnameIn } from "@/lib/machines";
import type { Cloudflare, Made } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { catchFocus } from "@/lib/page-focus";
import { markSignedOut, refreshAfterChange } from "@/lib/store";

interface Notice {
  readonly message: string;
  readonly ok: boolean;
}

const PICK =
  "edge text-sm text-fg rounded-panel flex h-(--control) w-full cursor-pointer items-center justify-between gap-2 px-3 text-left [--fill:var(--surface)] hover:[--fill:var(--hover)] data-open:[--fill:var(--hover)]";

const settle = async (
  outcome: ActionOutcome,
  onNotice: (notice: Notice | null) => void,
  sayDone: boolean
) => {
  if (outcome.signedOut) {
    markSignedOut();

    return;
  }

  if (!outcome.ok || sayDone) {
    onNotice({ message: outcome.message, ok: outcome.ok });
  }

  if (outcome.ok) {
    await refreshAfterChange();
  }
};

interface PickProps {
  label: string;
  onChange: (value: string) => void;
  options: readonly Named[];
  value: string;
  optionValue: (option: Named) => string;
}

const Pick = ({ label, onChange, options, value, optionValue }: PickProps) => (
  <div className="flex flex-col gap-2">
    <Select
      className={PICK}
      label={label}
      labelShown
      onChoose={onChange}
      options={options.map((option) => ({
        label: option.name,
        value: optionValue(option),
      }))}
      value={value}
    />
  </div>
);

const idOf = (option: Named) => option.id;
const nameOf = (option: Named) => option.name;

interface CardProps {
  notice: ReactNode;
  onNotice: (notice: Notice | null) => void;
}

const ConnectForm = ({ notice, onNotice }: CardProps) => {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [phase, setPhase] = useState<"idle" | "sending">("idle");
  const [accounts, setAccounts] = useState<readonly Named[] | null>(null);
  const [account, setAccount] = useState("");
  const [zones, setZones] = useState<readonly Named[] | null>(null);
  const [zone, setZone] = useState("");
  const [isRefused, setIsRefused] = useState(false);
  const around = use(AroundContext);

  const handleSubmit = async () => {
    const token = value.trim();

    if (token === "") {
      input.current?.focus();

      return;
    }

    const connect: ConnectRequest = { token };

    if (accounts !== null) {
      connect.account = account;
    }

    if (zones !== null) {
      connect.zone = zone;
    }

    setValue("");
    setPhase("sending");
    onNotice(null);

    const outcome = await requestConnect(connect);

    setPhase("idle");
    setIsRefused(!outcome.ok);

    if (outcome.ok) {
      around?.onDone(outcome.message);
    }

    if (outcome.choices?.what === "account") {
      setAccounts(outcome.choices.options);
      setAccount(outcome.choices.options[0]?.id ?? "");
      setZones(null);
    } else if (outcome.choices?.what === "zone") {
      setZones(outcome.choices.options);
      setZone(outcome.choices.options[0]?.name ?? "");
    }

    if (!outcome.ok) {
      catchFocus(input.current);
    }

    await settle(outcome, onNotice, false);
  };

  const sending = phase === "sending";
  useAddPhase(phaseOf(sending, isRefused));

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void handleSubmit();
      }}
    >
      <div className="p-4">
        <div className="flex flex-col gap-4">
          {accounts === null ? null : (
            <Pick
              label="Account"
              onChange={setAccount}
              options={accounts}
              value={account}
              optionValue={idOf}
            />
          )}
          {zones === null ? null : (
            <Pick
              label="Zone"
              onChange={setZone}
              options={zones}
              value={zone}
              optionValue={nameOf}
            />
          )}
          <label className="sr-only" htmlFor={inputId}>
            Cloudflare API token
          </label>
          <input
            autoComplete="off"
            className={FIELD}
            id={inputId}
            onChange={(event) => {
              setValue(event.target.value);
            }}
            placeholder="Paste API token"
            readOnly={sending}
            ref={input}
            spellCheck={false}
            type="password"
            value={value}
          />
        </div>
        {notice}
      </div>
      <CardFoot
        note={
          sending ? (
            <p aria-live="polite">{HUB_ACTIONS.connect.sending()}</p>
          ) : (
            <p>{TOKEN_NOTE}</p>
          )
        }
      >
        <button
          aria-busy={sending}
          className={PRIMARY}
          disabled={sending || value.trim() === ""}
          type="submit"
        >
          <BusyLabel
            busy={sending}
            idle={HUB_ACTIONS.connect.label}
            working={HUB_ACTIONS.connect.busyLabel}
          />
        </button>
      </CardFoot>
    </form>
  );
};

interface ConnectedProps extends CardProps {
  cloudflare: Cloudflare;
}

type DisconnectPhase = "confirming" | "idle" | "sending";

const Connected = ({ cloudflare, notice, onNotice }: ConnectedProps) => {
  const [phase, setPhase] = useState<DisconnectPhase>("idle");
  const { attach, element, ref } = useAnchor();
  const spec = HUB_ACTIONS.disconnect;
  const confirming = phase === "confirming";
  const sending = phase === "sending";

  useFocusNext(ref, phase !== "idle");

  const handleCancel = () => {
    setPhase("idle");
  };

  const handleConfirm = async () => {
    setPhase("sending");
    onNotice(null);

    const outcome = await requestAction("disconnect", "");

    setPhase("idle");
    await settle(outcome, onNotice, true);
  };

  return (
    <>
      <div className="p-4">
        <p className="text-muted text-sm">{connectedSentence(cloudflare)}</p>
        {sending ? (
          <p
            aria-live="polite"
            className="enter border-line text-muted mt-4 border-t pt-3 text-sm"
          >
            {spec.sending()}
          </p>
        ) : null}
        {notice}
      </div>
      <CardFoot>
        <button
          aria-busy={sending}
          aria-expanded={confirming}
          className={ACTION}
          disabled={sending}
          onClick={() => {
            if (confirming) {
              handleCancel();

              return;
            }

            onNotice(null);
            setPhase("confirming");
          }}
          ref={attach}
          type="button"
        >
          <BusyLabel
            busy={sending}
            idle={spec.label}
            working={spec.busyLabel}
          />
        </button>
        <Ask
          anchor={element}
          confirmLabel={spec.label}
          message={spec.confirm()}
          onCancel={handleCancel}
          onConfirm={() => {
            void handleConfirm();
          }}
          open={confirming}
          sending={sending}
        />
      </CardFoot>
    </>
  );
};

const CloudflareRead = ({ cloudflare }: { cloudflare: Cloudflare }) => (
  <div className={CARD}>
    <p className="p-4 text-sm">{connectedSentence(cloudflare)}</p>
    <CardFoot
      note={
        <p>
          <RoleText ask="connect-cloudflare" what="Changing the login" />
        </p>
      }
    />
  </div>
);

const useNotice = () => {
  const [notice, setNotice] = useState<Notice | null>(null);

  const said =
    notice === null ? null : (
      <p
        aria-live="polite"
        className={`enter border-line mt-4 border-t pt-3 text-sm ${notice.ok ? "text-muted" : "text-fg"}`}
        role={notice.ok ? undefined : "alert"}
      >
        {notice.message}
      </p>
    );

  return { onNotice: setNotice, notice: said };
};

/** The form that gives the hub a login at Cloudflare, in the add dialog. */
export const ConnectCloudflare = () => <ConnectForm {...useNotice()} />;

/** The hub's login at Cloudflare, and a way to forget it. */
export const CloudflareCard = ({ cloudflare }: { cloudflare: Cloudflare }) => {
  const notice = useNotice();
  const may = useMay();

  return may("connect-cloudflare") ? (
    <div className={CARD}>
      <Connected cloudflare={cloudflare} {...notice} />
    </div>
  ) : (
    <CloudflareRead cloudflare={cloudflare} />
  );
};

const TunnelRow = ({ made }: { made: Made }) => {
  const control = useMachineAction(made.name);
  const may = useMay();

  return (
    <li className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm wrap-anywhere">{hostnameIn(made)}</p>
          <p className="text-muted text-sm">{`Made for ${made.name}`}</p>
        </div>
        {may("take-down") ? (
          <ActionButton action="take-down" control={control} />
        ) : null}
      </div>
      <ActionNotice control={control} eligible={["take-down"]} />
    </li>
  );
};

/** What the hub made at Cloudflare and has not taken down. */
export const Tunnels = ({ tunnels }: { tunnels: readonly Made[] }) => (
  <Section title="Hostnames at Cloudflare">
    <ul className={`${CARD} divide-line flex flex-col divide-y`}>
      {tunnels.map((made) => (
        <TunnelRow key={made.name} made={made} />
      ))}
    </ul>
  </Section>
);
