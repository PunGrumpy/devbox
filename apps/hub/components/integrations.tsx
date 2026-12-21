"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { PropsWithChildren, ReactNode, Ref } from "react";

import { Ask, useAnchor, useFocusBack } from "@/components/actions";
import { BrandMark, IconTile } from "@/components/brand";
import { Command } from "@/components/command";
import { ACTION, BusyLabel, CARD, PRIMARY } from "@/components/frame";
import { LinkOutIcon } from "@/components/icons";
import { Select } from "@/components/select";
import {
  connectedSentence,
  HUB_ACTIONS,
  requestAction,
  requestConnect,
} from "@/lib/actions";
import type { ActionOutcome, ConnectRequest, Named } from "@/lib/actions";
import {
  CLOUDFLARE,
  HOSTED_BOXES,
  MACHINE_LIST,
  MCP,
  mcpCommand,
} from "@/lib/integrations";
import type { Integration } from "@/lib/integrations";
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

interface NoticeProps {
  onNotice: (notice: Notice | null) => void;
}

const ConnectForm = ({ onNotice }: NoticeProps) => {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [phase, setPhase] = useState<"idle" | "sending">("idle");
  const [accounts, setAccounts] = useState<readonly Named[] | null>(null);
  const [account, setAccount] = useState("");
  const [zones, setZones] = useState<readonly Named[] | null>(null);
  const [zone, setZone] = useState("");

  useEffect(() => {
    input.current?.focus();
  }, []);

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
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void handleSubmit();
      }}
    >
      <p aria-live="polite">
        {sending
          ? HUB_ACTIONS.connect.sending()
          : "Make an API token with Cloudflare Tunnel Edit, Zone Read, DNS Edit and Zone WAF Edit, for one zone."}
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
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor={inputId}>
          Cloudflare API token
        </label>
        <input
          autoComplete="off"
          className={`${FIELD} placeholder:text-muted flex-[1_1_16rem] font-mono`}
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
      </div>
    </form>
  );
};

interface RowProps extends PropsWithChildren {
  action: ReactNode;
  about?: string;
  focusRef?: Ref<HTMLLIElement>;
  integration: Integration;
}

const Row = ({ action, about, children, focusRef, integration }: RowProps) => (
  <li className="flex flex-col" ref={focusRef} tabIndex={-1}>
    <div className="flex items-center gap-3 px-4 py-3">
      <IconTile>
        <BrandMark
          brand={{
            icon: integration.icon,
            kind: null,
            mark: null,
            name: integration.name,
          }}
          className="text-muted size-5"
          fallback={integration.glyph}
        />
      </IconTile>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h2 className="text-sm">{integration.name}</h2>
          <a
            aria-label={`${integration.name} in the docs`}
            className="text-muted hover:text-fg relative transition-[color] duration-(--speed-quick) after:absolute after:-inset-2"
            href={integration.href}
            rel="noreferrer"
            target="_blank"
          >
            <LinkOutIcon className="size-3.5" />
          </a>
        </div>
        <p className="text-muted text-sm">{about ?? integration.about}</p>
      </div>
      {action}
    </div>
    {children}
  </li>
);

const Body = ({ children, id }: PropsWithChildren<{ id?: string }>) => (
  <div
    className="enter text-muted max-side:pl-4 flex max-w-(--measure) flex-col gap-3 pr-4 pb-4 pl-16 text-sm"
    id={id}
  >
    {children}
  </div>
);

interface OpenRowProps extends PropsWithChildren {
  integration: Integration;
  label: string;
  onToggle: () => void;
  open: boolean;
}

interface OpenButtonProps extends Omit<
  OpenRowProps,
  "children" | "integration"
> {
  controls: string;
  name: string;
}

const OpenButton = ({
  controls,
  label,
  name,
  onToggle,
  open,
}: OpenButtonProps) => (
  <button
    aria-controls={open ? controls : undefined}
    aria-expanded={open}
    aria-label={`${open ? "Close" : label} ${name}`}
    className={ACTION}
    onClick={onToggle}
    type="button"
  >
    <BusyLabel busy={open} idle={label} working="Close" />
  </button>
);

const OpenRow = ({
  children,
  integration,
  label,
  onToggle,
  open,
}: OpenRowProps) => {
  const id = useId();

  return (
    <Row
      action={
        <OpenButton
          controls={id}
          label={label}
          name={integration.name}
          onToggle={onToggle}
          open={open}
        />
      }
      integration={integration}
    >
      {open ? <Body id={id}>{children}</Body> : null}
    </Row>
  );
};

type DisconnectPhase = "confirming" | "idle" | "sending";

const Disconnect = ({ onNotice }: NoticeProps) => {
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
    onNotice({ message: spec.sending(), ok: true });

    const outcome = await requestAction("disconnect", "");

    setPhase("idle");
    onNotice(null);
    await settle(outcome, onNotice, true);
  };

  return (
    <>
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
        <BusyLabel busy={sending} idle={spec.label} working={spec.busyLabel} />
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
    </>
  );
};

interface CloudflareRowProps {
  cloudflare: Cloudflare | null;
  onToggle: () => void;
  open: boolean;
}

const CloudflareRow = ({ cloudflare, onToggle, open }: CloudflareRowProps) => {
  const id = useId();
  const [notice, setNotice] = useState<Notice | null>(null);
  const row = useRef<HTMLLIElement>(null);
  const connecting = open && cloudflare === null;

  useFocusBack(row, cloudflare !== null);
  useFocusBack(row, cloudflare === null);

  return (
    <Row
      about={cloudflare === null ? undefined : connectedSentence(cloudflare)}
      action={
        cloudflare === null ? (
          <OpenButton
            controls={id}
            label={HUB_ACTIONS.connect.label}
            name={CLOUDFLARE.name}
            onToggle={() => {
              setNotice(null);
              onToggle();
            }}
            open={open}
          />
        ) : (
          <Disconnect onNotice={setNotice} />
        )
      }
      focusRef={row}
      integration={CLOUDFLARE}
    >
      {connecting || notice !== null ? (
        <Body id={id}>
          {connecting ? <ConnectForm onNotice={setNotice} /> : null}
          {notice === null ? null : (
            <p
              aria-live="polite"
              className={notice.ok ? undefined : "text-fg"}
              role={notice.ok ? undefined : "alert"}
            >
              {notice.message}
            </p>
          )}
        </Body>
      ) : null}
    </Row>
  );
};

const subscribeNever = () => () => null;
const originNow = () => window.location.origin;
const originOnServer = () => "";

/** Everything outside devbox that the hub works with, a row each: where machines come from, what publishes them, and what reads the hub. A row opens on what it takes to set up, one at a time. */
export const Integrations = ({
  cloudflare,
}: {
  cloudflare: Cloudflare | null;
}) => {
  const origin = useSyncExternalStore(
    subscribeNever,
    originNow,
    originOnServer
  );

  const [opened, setOpened] = useState<string | null>(null);

  const rowOf = ({ name }: Integration) => ({
    onToggle: () => {
      setOpened(opened === name ? null : name);
    },
    open: opened === name,
  });

  return (
    <ul
      aria-label="Integrations"
      className={`${CARD} divide-line flex flex-col divide-y`}
    >
      <CloudflareRow cloudflare={cloudflare} {...rowOf(CLOUDFLARE)} />
      {HOSTED_BOXES.map((box) => (
        <OpenRow
          integration={box}
          key={box.name}
          label="Set up"
          {...rowOf(box)}
        >
          <p>{box.steps}</p>
          <Command text={box.command} />
        </OpenRow>
      ))}
      <OpenRow integration={MCP} label="Set up" {...rowOf(MCP)}>
        <p>
          Set HUB_READ_TOKEN on the hub first. Until then, /mcp answers 404.
          Then add the hub to Claude Code:
        </p>
        <Command text={mcpCommand(origin)} />
      </OpenRow>
      <OpenRow integration={MACHINE_LIST} label="Show" {...rowOf(MACHINE_LIST)}>
        <Command text="devbox machines --json" />
      </OpenRow>
    </ul>
  );
};
