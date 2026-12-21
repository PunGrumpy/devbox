"use client";

import { useId, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { Ask, useAnchor, useFocusBack } from "@/components/actions";
import { Command } from "@/components/command";
import {
  ACTION,
  BusyLabel,
  Card,
  CARD,
  CardFoot,
  Frame,
  PRIMARY,
  UNDERLINED_LINK,
} from "@/components/frame";
import { Select } from "@/components/select";
import {
  connectedSentence,
  HUB_ACTIONS,
  requestAction,
  requestConnect,
} from "@/lib/actions";
import type { ActionOutcome, ConnectRequest, Named } from "@/lib/actions";
import { HOSTED_BOXES, MCP_DOC, mcpCommand } from "@/lib/integrations";
import type { Cloudflare } from "@/lib/machines";
import { markSignedOut, refresh } from "@/lib/store";

interface Notice {
  readonly message: string;
  readonly ok: boolean;
}

const FIELD =
  "edge text-sm text-fg rounded-panel w-full px-3 py-2 [--fill:var(--surface)]";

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
    await refresh();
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
      className={`${FIELD} flex cursor-pointer items-center justify-between gap-2 text-left hover:[--fill:var(--hover)] data-open:[--fill:var(--hover)]`}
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

    if (outcome.choices?.what === "account") {
      setAccounts(outcome.choices.options);
      setAccount(outcome.choices.options[0]?.id ?? "");
      setZones(null);
    } else if (outcome.choices?.what === "zone") {
      setZones(outcome.choices.options);
      setZone(outcome.choices.options[0]?.name ?? "");
    }

    if (!outcome.ok) {
      input.current?.focus();
    }

    await settle(outcome, onNotice, false);
  };

  const sending = phase === "sending";

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void handleSubmit();
      }}
    >
      <div className="p-4">
        <div className="flex flex-col gap-4">
          <p className="text-muted text-sm">
            The hub publishes a machine on the internet through a Cloudflare
            Tunnel.
          </p>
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
            className={`${FIELD} placeholder:text-muted font-mono`}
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
            <p>
              Make an API token with Cloudflare Tunnel Edit, DNS Edit and Zone
              WAF Edit, for one zone.
            </p>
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

  useFocusBack(ref, phase !== "idle");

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

const CloudflareCard = ({ cloudflare }: { cloudflare: Cloudflare | null }) => {
  const [notice, setNotice] = useState<Notice | null>(null);
  const card = useRef<HTMLDivElement>(null);

  useFocusBack(card, cloudflare !== null);
  useFocusBack(card, cloudflare === null);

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

  return (
    <Frame
      id="cloudflare"
      meta={cloudflare === null ? "not connected" : cloudflare.zone}
      title="Cloudflare"
    >
      <div className={CARD} ref={card} tabIndex={-1}>
        {cloudflare === null ? (
          <ConnectForm notice={said} onNotice={setNotice} />
        ) : (
          <Connected
            cloudflare={cloudflare}
            notice={said}
            onNotice={setNotice}
          />
        )}
      </div>
    </Frame>
  );
};

interface DocLinkProps {
  children: string;
  href: string;
}

const DocLink = ({ children, href }: DocLinkProps) => (
  <a className={UNDERLINED_LINK} href={href} rel="noreferrer" target="_blank">
    {children}
  </a>
);

const HostedBoxes = () => (
  <Frame title="Hosted boxes">
    {HOSTED_BOXES.map(({ about, command, href, name }) => (
      <Card className="gap-3" key={name}>
        <h3 className="text-sm">
          <DocLink href={href}>{name}</DocLink>
        </h3>
        <p className="text-muted text-sm">{about}</p>
        <Command text={command} />
      </Card>
    ))}
  </Frame>
);

const subscribeNever = () => () => null;
const originNow = () => window.location.origin;
const originOnServer = () => "";

const AgentsAndScripts = () => {
  const origin = useSyncExternalStore(
    subscribeNever,
    originNow,
    originOnServer
  );

  return (
    <Frame meta="read only" title="Agents and scripts">
      <Card className="gap-3">
        <h3 className="text-sm">
          <DocLink href={MCP_DOC}>MCP</DocLink>
        </h3>
        <p className="text-muted text-sm">
          Lets a coding agent ask this hub about your machines. Set
          HUB_READ_TOKEN on the hub first. Until then, /mcp answers 404.
        </p>
        <Command text={mcpCommand(origin)} />
      </Card>
      <Card className="gap-3">
        <h3 className="text-sm">Machine list as JSON</h3>
        <p className="text-muted text-sm">
          For a script on a machine with devbox.
        </p>
        <Command text="devbox machines --json" />
      </Card>
    </Frame>
  );
};

/** Everything outside devbox that the hub works with: where machines come from, what publishes them, and what reads the hub. */
export const Integrations = ({
  cloudflare,
}: {
  cloudflare: Cloudflare | null;
}) => (
  <div className="flex max-w-(--measure) flex-col gap-6">
    <HostedBoxes />
    <CloudflareCard cloudflare={cloudflare} />
    <AgentsAndScripts />
  </div>
);
