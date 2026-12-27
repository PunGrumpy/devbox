"use client";

import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";

import {
  ActionButton,
  ActionNotice,
  Ask,
  useAnchor,
  useFocusBack,
  useMachineAction,
} from "@/components/actions";
import { IconTile, IntegrationMark } from "@/components/brand";
import { Command } from "@/components/command";
import {
  ACTION,
  Badge,
  BusyLabel,
  CARD,
  Card,
  CardFoot,
  COLUMN,
  INTEGRATION_ABOUT,
  INTEGRATION_ROW,
  INTEGRATION_WORDS,
  PILL,
  PRIMARY,
  Section,
  UNDERLINED_LINK,
  WHOLE_LINK,
} from "@/components/frame";
import { LinkOutIcon } from "@/components/icons";
import { McpCommand } from "@/components/mcp-command";
import { PageLink } from "@/components/page-link";
import { RoleText } from "@/components/role";
import { Select } from "@/components/select";
import {
  connectedSentence,
  HUB_ACTIONS,
  requestAction,
  requestConnect,
} from "@/lib/actions";
import type { ActionOutcome, ConnectRequest, Named } from "@/lib/actions";
import {
  connectedTo,
  HOSTED_BOXES,
  INTEGRATION_GROUPS,
  INTEGRATIONS,
  MCP_STEPS,
  TOKEN_NOTE,
} from "@/lib/integrations";
import type { IntegrationId } from "@/lib/integrations";
import { hostnameIn } from "@/lib/machines";
import type { Cloudflare, Made } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { hrefOf } from "@/lib/route";
import { markSignedOut, refreshAfterChange } from "@/lib/store";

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

const CloudflareRead = ({ cloudflare }: { cloudflare: Cloudflare | null }) => (
  <div className={CARD}>
    <p className="p-4 text-sm">
      {cloudflare === null
        ? "The hub has no Cloudflare login."
        : connectedSentence(cloudflare)}
    </p>
    <CardFoot
      note={
        <p>
          <RoleText ask="connect-cloudflare" what="Changing the login" />
        </p>
      }
    />
  </div>
);

const CloudflareCard = ({ cloudflare }: { cloudflare: Cloudflare | null }) => {
  const [notice, setNotice] = useState<Notice | null>(null);
  const may = useMay();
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

  if (!may("connect-cloudflare")) {
    return <CloudflareRead cloudflare={cloudflare} />;
  }

  return (
    <div className={CARD} ref={card} tabIndex={-1}>
      {cloudflare === null ? (
        <ConnectForm notice={said} onNotice={setNotice} />
      ) : (
        <Connected cloudflare={cloudflare} notice={said} onNotice={setNotice} />
      )}
    </div>
  );
};

const McpCard = () => (
  <Card className="gap-3">
    <p className="text-muted text-sm">{MCP_STEPS}</p>
    <McpCommand />
    <p className="text-muted text-sm">
      <PageLink
        className={UNDERLINED_LINK}
        href={hrefOf({ kind: "settings", section: "agents" })}
      >
        Agent access
      </PageLink>{" "}
      lists each agent’s token and what it may deploy.
    </p>
  </Card>
);

const HostedBox = ({ id }: { id: keyof typeof HOSTED_BOXES }) => (
  <Card className="gap-3">
    <p className="text-muted text-sm">{HOSTED_BOXES[id].steps}</p>
    <Command text={HOSTED_BOXES[id].command} />
  </Card>
);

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

const Tunnels = ({ tunnels }: { tunnels: readonly Made[] }) => (
  <Section title="Hostnames at Cloudflare">
    <ul className={`${CARD} divide-line flex flex-col divide-y`}>
      {tunnels.map((made) => (
        <TunnelRow key={made.name} made={made} />
      ))}
    </ul>
  </Section>
);

interface IntegrationProps {
  cloudflare: Cloudflare | null;
  id: IntegrationId;
  /** What the hub made at Cloudflare and has not taken down. */
  tunnels?: readonly Made[];
}

const SetUp = ({ cloudflare, id, tunnels }: IntegrationProps) => {
  switch (id) {
    case "cloudflare": {
      return (
        <>
          <CloudflareCard cloudflare={cloudflare} />
          {tunnels === undefined || tunnels.length === 0 ? null : (
            <Tunnels tunnels={tunnels} />
          )}
        </>
      );
    }

    case "instabox":
    case "upstash": {
      return <HostedBox id={id} />;
    }

    case "machine-list": {
      return (
        <Card>
          <Command text="devbox machines --json" />
        </Card>
      );
    }

    case "mcp": {
      return <McpCard />;
    }

    default: {
      return id satisfies never;
    }
  }
};

const Tile = ({ id }: { id: IntegrationId }) => (
  <IconTile>
    <IntegrationMark className="text-muted size-5" id={id} />
  </IconTile>
);

/** One integration's own page: what it is, a way to its docs, and what it takes to set up. */
export const IntegrationPage = ({
  cloudflare,
  id,
  tunnels,
}: IntegrationProps) => {
  const { about, doc, name } = INTEGRATIONS[id];

  return (
    <div className={`${COLUMN} gap-6 pt-8`}>
      <header className="flex items-center gap-3">
        <Tile id={id} />
        <div className="min-w-0 flex-1">
          <h1 className="font-heading text-lg">{name}</h1>
          <p className="text-muted text-sm">{about}</p>
        </div>
        <a className={PILL} href={doc} rel="noreferrer" target="_blank">
          Docs
          <LinkOutIcon />
        </a>
      </header>
      <SetUp cloudflare={cloudflare} id={id} tunnels={tunnels} />
    </div>
  );
};

interface RowProps {
  account: string | null;
  id: IntegrationId;
}

const Row = ({ account, id }: RowProps) => {
  const { about, action, doc, name } = INTEGRATIONS[id];
  const may = useMay();
  const leads = account === null ? action : "Manage";

  const label =
    id === "cloudflare" && !may("connect-cloudflare") ? "View" : leads;

  return (
    <li
      className={`hover:bg-fg/4 relative transition-[background-color] duration-(--speed-quick) ${INTEGRATION_ROW}`}
    >
      <Tile id={id} />
      <div className={INTEGRATION_WORDS}>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-heading text-sm">{name}</h3>
          {account === null ? null : <Badge>Connected</Badge>}
          <a
            aria-label={`${name} in the docs`}
            className="text-muted hover:text-fg relative z-10 transition-[color] duration-(--speed-quick) after:absolute after:-inset-2"
            href={doc}
            rel="noreferrer"
            target="_blank"
          >
            <LinkOutIcon className="size-3.5" />
          </a>
        </div>
        <p className={`text-muted text-sm ${INTEGRATION_ABOUT}`}>{about}</p>
      </div>
      {account === null ? null : (
        <span className="text-muted max-side:hidden max-w-48 truncate text-sm">
          {account}
        </span>
      )}
      <PageLink
        aria-label={`${label} ${name}`}
        className={`${ACTION} static! ${WHOLE_LINK}`}
        href={hrefOf({ integration: id, kind: "integrations" })}
      >
        {label}
      </PageLink>
    </li>
  );
};

interface GroupProps {
  cloudflare: Cloudflare | null;
  ids: readonly IntegrationId[];
  title: string;
}

const Group = ({ cloudflare, ids, title }: GroupProps) => {
  const heading = useId();
  const connected = new Set<IntegrationId>(connectedTo(cloudflare));

  return (
    <section aria-labelledby={heading}>
      <h2 className="text-muted mb-2 text-sm" id={heading}>
        {title}
      </h2>
      <ul className={`${CARD} divide-line flex flex-col divide-y`}>
        {ids.map((id) => (
          <Row
            account={connected.has(id) ? (cloudflare?.zone ?? null) : null}
            id={id}
            key={id}
          />
        ))}
      </ul>
    </section>
  );
};

/** Everything outside devbox that the hub works with: a row each, in groups, whose button leads to its own page. */
export const Integrations = ({
  cloudflare,
}: {
  cloudflare: Cloudflare | null;
}) => (
  <div className={`${COLUMN} gap-8 pt-8`}>
    <h1 className="font-heading text-lg">Integrations</h1>
    {INTEGRATION_GROUPS.map(({ ids, title }) => (
      <Group cloudflare={cloudflare} ids={ids} key={title} title={title} />
    ))}
  </div>
);
