"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  Ask,
  useAnchor,
  useFocusBack,
  useFocusNext,
} from "@/components/actions";
import { Command } from "@/components/command";
import { DeployPicker } from "@/components/deploy-picker";
import { ActionRow, ARRIVE, Input } from "@/components/form";
import {
  ACTION,
  BusyLabel,
  CARD,
  CardFoot,
  EmptyCard,
  PRIMARY,
  SMALL_ACTION,
  UNDERLINED_LINK,
} from "@/components/frame";
import { Refusal } from "@/components/mark";
import { McpCommand } from "@/components/mcp-command";
import { Refresh } from "@/components/pages";
import { RoleNote } from "@/components/role";
import { Setting, SettingCard, SettingWords } from "@/components/setting";
import { useStillRows } from "@/components/still-rows";
import { TabSection } from "@/components/tab-parts";
import {
  agentNameIn,
  chosenText,
  deployChoices,
  deployKey,
  NAME_PROBLEM,
  removalQuestion,
  requestDeploys,
  requestMake,
  requestRemoval,
  toggled,
} from "@/lib/agent-tokens";
import type {
  AgentToken,
  Deploy,
  DeployChoice,
  MadeToken,
} from "@/lib/agent-tokens";
import { agentTokensStore } from "@/lib/agent-tokens-store";
import { MCP_ADD } from "@/lib/integrations";
import { meStore } from "@/lib/me-store";
import { useMay } from "@/lib/my-role";
import { catchFocus } from "@/lib/page-focus";
import { getServerProjects, projectsStore } from "@/lib/projects-store";
import type { ProjectsState } from "@/lib/projects-store";
import { may } from "@/lib/roles";
import { markSignedOut } from "@/lib/store";

interface Said {
  readonly about: string | null;
  readonly message: string;
}

type Outcome = Awaited<
  ReturnType<typeof requestDeploys | typeof requestMake | typeof requestRemoval>
>;

const NO_DEPLOYS: readonly Deploy[] = [];

const useFirstFocus = () => {
  const box = useRef<HTMLFormElement>(null);

  useEffect(() => {
    box.current
      ?.querySelector<HTMLElement>("input, button")
      ?.focus({ preventScroll: true });
  }, []);

  return box;
};

interface MakeTokenProps {
  onCancel: () => void;
  onMade: (made: MadeToken) => void;
  onSettled: (outcome: Outcome, about: null) => Promise<void>;
  projects: ProjectsState;
  said: Said | null;
}

const MakeToken = ({
  onCancel,
  onMade,
  onSettled,
  projects,
  said,
}: MakeTokenProps) => {
  const id = useId();
  const form = useFirstFocus();
  const [typed, setTyped] = useState("");
  const [chosen, setChosen] = useState(NO_DEPLOYS);
  const [phase, setPhase] = useState<"idle" | "sending" | "unread">("idle");
  const sending = phase === "sending";

  useFocusBack(sending);

  const make = async () => {
    const name = agentNameIn(typed);

    if (name === null) {
      setPhase("unread");
      form.current?.querySelector("input")?.focus();

      return;
    }

    setPhase("sending");
    const outcome = await requestMake(name, chosen);

    if (outcome.ok) {
      onMade(outcome.value);
    }

    await onSettled(outcome, null);
    setPhase("idle");
  };

  return (
    <form
      aria-label="New token"
      className={`${CARD} ${ARRIVE}`}
      onSubmit={(event) => {
        event.preventDefault();

        if (!sending) {
          void make();
        }
      }}
      ref={form}
    >
      <div className="flex flex-col gap-4 p-4">
        <Input
          hint="The record and each release it asks for show this name."
          id={id}
          label="Agent’s name"
          onChange={(value) => {
            setTyped(value);
            setPhase("idle");
          }}
          placeholder="Codex on edge-7"
          problem={NAME_PROBLEM}
          shown={phase === "unread"}
          value={typed}
        />
        <DeployPicker
          busy={sending}
          choices={deployChoices(NO_DEPLOYS, projects.projects)}
          chosen={chosen}
          onToggle={(deploy) => {
            setChosen((was) => toggled(was, deploy));
          }}
          phase={projects.phase}
        />
      </div>
      <CardFoot
        note={
          said === null ? (
            chosenText(chosen.length)
          ) : (
            <Refusal>{said.message}</Refusal>
          )
        }
      >
        <button
          className={ACTION}
          disabled={sending}
          onClick={onCancel}
          type="button"
        >
          Cancel
        </button>
        <button
          aria-busy={sending}
          className={PRIMARY}
          disabled={sending || typed.trim() === ""}
          type="submit"
        >
          <BusyLabel busy={sending} idle="Make token" working="Making…" />
        </button>
      </CardFoot>
    </form>
  );
};

const NewToken = ({
  made,
  onDone,
}: {
  made: MadeToken;
  onDone: () => void;
}) => {
  const id = useId();
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    catchFocus(box.current);
  }, []);

  return (
    <section
      aria-describedby={`${id}-once`}
      aria-labelledby={id}
      className={`${CARD} ${ARRIVE} outline-none`}
      ref={box}
      tabIndex={-1}
    >
      <div className="flex flex-col gap-3 p-4">
        <div>
          <h3 className="font-heading text-sm wrap-anywhere" id={id}>
            {`Token of ${made.name}`}
          </h3>
          <p className="text-muted text-sm" id={`${id}-once`}>
            Copy it now. The hub will not show it again.
          </p>
        </div>
        <Command label="Copy token" text={made.token} />
        <p className="text-muted mt-2 text-sm">{MCP_ADD}</p>
        <McpCommand />
      </div>
      <CardFoot note="If it gets lost, remove it below and make another.">
        <button className={ACTION} onClick={onDone} type="button">
          Done
        </button>
      </CardFoot>
    </section>
  );
};

const SHOWN = 4;

const whereOf = ({ isGone, machine, project }: DeployChoice) =>
  `${project} on ${machine}${isGone ? " (gone)" : ""}`;

const Deploys = ({ deploys }: { deploys: readonly DeployChoice[] }) => {
  const [isWhole, setIsWhole] = useState(false);

  if (deploys.length === 0) {
    return "Only reads.";
  }

  const shown = isWhole ? deploys : deploys.slice(0, SHOWN);

  return (
    <span className="wrap-anywhere">
      {`May deploy ${shown.map(whereOf).join(", ")}`}
      {deploys.length > SHOWN ? (
        <>
          {isWhole ? ". " : " "}
          <button
            aria-expanded={isWhole}
            className={`${UNDERLINED_LINK} cursor-pointer`}
            onClick={() => {
              setIsWhole((was) => !was);
            }}
            type="button"
          >
            {isWhole ? "Show fewer" : `and ${deploys.length - SHOWN} more`}
          </button>
        </>
      ) : (
        "."
      )}
    </span>
  );
};

interface TokenProps {
  onSettled: (outcome: Outcome, about: string) => Promise<void>;
  projects: ProjectsState;
  said: Said | null;
  token: AgentToken;
}

interface EditTokenProps extends TokenProps {
  had: readonly Deploy[];
  onClose: () => void;
}

const EditToken = ({
  had,
  onClose,
  onSettled,
  projects,
  said,
  token,
}: EditTokenProps) => {
  const form = useFirstFocus();
  const [chosen, setChosen] = useState(had);
  const [phase, setPhase] = useState<"idle" | "sending">("idle");
  const sending = phase === "sending";

  useFocusBack(sending);

  const save = async () => {
    setPhase("sending");
    const outcome = await requestDeploys(token, chosen);
    await onSettled(outcome, token.id);
    setPhase("idle");

    if (outcome.ok) {
      onClose();
    }
  };

  return (
    <li>
      <form
        aria-label={`What ${token.name} may deploy`}
        className="flex flex-col gap-4 p-4 text-sm"
        onSubmit={(event) => {
          event.preventDefault();

          if (!sending) {
            void save();
          }
        }}
        ref={form}
      >
        <p className="font-heading wrap-anywhere">{token.name}</p>
        <DeployPicker
          busy={sending}
          choices={deployChoices(had, projects.projects)}
          chosen={chosen}
          onToggle={(deploy) => {
            setChosen((was) => toggled(was, deploy));
          }}
          phase={projects.phase}
        />
        <ActionRow
          note={
            said === null ? (
              chosenText(chosen.length)
            ) : (
              <Refusal>{said.message}</Refusal>
            )
          }
        >
          <button
            className={ACTION}
            disabled={sending}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button
            aria-busy={sending}
            className={PRIMARY}
            disabled={sending}
            type="submit"
          >
            <BusyLabel busy={sending} idle="Save" working="Saving…" />
          </button>
        </ActionRow>
      </form>
    </li>
  );
};

const RemoveToken = ({
  onSettled,
  token,
}: Pick<TokenProps, "onSettled" | "token">) => {
  const [phase, setPhase] = useState<"asking" | "idle" | "sending">("idle");
  const { attach, element, ref } = useAnchor();
  const sending = phase === "sending";

  useFocusNext(ref, phase !== "idle");

  const remove = async () => {
    setPhase("sending");
    await onSettled(await requestRemoval(token), token.id);
    setPhase("idle");
  };

  return (
    <>
      <button
        aria-busy={sending}
        aria-expanded={phase === "asking"}
        aria-label={`Remove the token of ${token.name}`}
        className={SMALL_ACTION}
        disabled={sending}
        onClick={() => {
          setPhase((was) => (was === "idle" ? "asking" : "idle"));
        }}
        ref={attach}
        type="button"
      >
        <BusyLabel busy={sending} idle="Remove" working="Removing…" />
      </button>
      <Ask
        anchor={element}
        confirmLabel="Remove"
        message={removalQuestion(token)}
        onCancel={() => {
          setPhase("idle");
        }}
        onConfirm={() => {
          void remove();
        }}
        open={phase === "asking"}
        sending={sending}
      />
    </>
  );
};

const TokenRow = ({ onSettled, projects, said, token }: TokenProps) => {
  const mayChange = useMay();
  const [had, setHad] = useState<readonly Deploy[] | null>(null);
  const change = useRef<HTMLButtonElement>(null);
  const isEdited = had !== null && mayChange("change-agent-token");

  useFocusNext(change, isEdited);

  if (isEdited) {
    return (
      <EditToken
        had={had}
        onClose={() => {
          setHad(null);
        }}
        onSettled={onSettled}
        projects={projects}
        said={said}
        token={token}
      />
    );
  }

  const held = new Set(token.deploys.map(deployKey));

  return (
    <Setting
      about={
        <>
          <Deploys
            deploys={deployChoices(token.deploys, projects.projects).filter(
              ({ key }) => held.has(key)
            )}
          />
          {said === null ? null : (
            <span className="mt-1 block">
              <Refusal>{said.message}</Refusal>
            </span>
          )}
        </>
      }
      name={token.name}
    >
      {mayChange("change-agent-token") ? (
        <>
          <button
            aria-label={`Change what ${token.name} may deploy`}
            className={SMALL_ACTION}
            onClick={() => {
              setHad(token.deploys);
            }}
            ref={change}
            type="button"
          >
            Change
          </button>
          <RemoveToken onSettled={onSettled} token={token} />
        </>
      ) : null}
    </Setting>
  );
};

const LIST_WORDS = [12, 9];

interface TokenListProps extends Pick<
  TokenProps,
  "onSettled" | "projects" | "said"
> {
  isAsking: boolean;
  tokens: readonly AgentToken[] | null;
}

const TokenList = ({ isAsking, said, tokens, ...rest }: TokenListProps) => {
  if (tokens === null) {
    return isAsking ? <SettingWords names={LIST_WORDS} /> : null;
  }

  return tokens.length === 0 ? (
    <EmptyCard>No agent has a token of its own yet.</EmptyCard>
  ) : (
    <SettingCard>
      {tokens.map((token) => (
        <TokenRow
          key={token.id}
          said={said?.about === token.id ? said : null}
          token={token}
          {...rest}
        />
      ))}
    </SettingCard>
  );
};

const STORES = [agentTokensStore];

const refreshTokens = async () => {
  await agentTokensStore.refresh();
};

const useTokens = () =>
  useSyncExternalStore(
    agentTokensStore.subscribe,
    agentTokensStore.getState,
    agentTokensStore.getServerState
  );

const useProjects = () =>
  useSyncExternalStore(
    projectsStore.subscribe,
    projectsStore.getState,
    getServerProjects
  );

// WARNING: a new token is in this component's state alone. It must reach no store, address or log.
export const AgentTokens = () => {
  const { rows: tokens, why } = useTokens();
  const projects = useProjects();
  const mayChange = useMay();
  const [said, setSaid] = useState<Said | null>(null);
  const [making, setMaking] = useState(false);
  const [made, setMade] = useState<MadeToken | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const still = useStillRows(list, STORES);
  const start = useRef<HTMLButtonElement>(null);
  const isMaking = making && mayChange("add-agent-token");

  useFocusNext(start, isMaking || made !== null);

  const settle = async (outcome: Outcome, about: string | null) => {
    if (!outcome.ok && outcome.signedOut) {
      markSignedOut();

      return;
    }

    setSaid(outcome.ok ? null : { about, message: outcome.message });
    await Promise.all([agentTokensStore.refresh(), meStore.refresh()]);

    const isThere = agentTokensStore
      .getState()
      .rows?.some(({ id }) => id === about);

    const mayStill = may(meStore.getState().user?.role, "remove-agent-token");

    if (!mayStill || (about !== null && isThere !== true)) {
      catchFocus(list.current);
    }
  };

  const isPlaced =
    said?.about === null
      ? isMaking
      : tokens?.some(({ id }) => id === said?.about) === true;

  return (
    <TabSection
      action={
        mayChange("add-agent-token") && !isMaking && made === null ? (
          <button
            className={SMALL_ACTION}
            onClick={() => {
              setSaid(null);
              setMaking(true);
            }}
            ref={start}
            type="button"
          >
            New token
          </button>
        ) : undefined
      }
      title="Agents’ own tokens"
    >
      <p className="text-muted text-sm">
        Each token reads every machine, its services and its logs, and deploys
        only the projects you choose for it.
      </p>
      {mayChange("add-agent-token") ? null : (
        <RoleNote ask="add-agent-token" what="Giving an agent a token" />
      )}
      {said === null || isPlaced ? null : (
        <p className="text-sm">
          <Refusal>{said.message}</Refusal>
        </p>
      )}
      {isMaking ? (
        <MakeToken
          onCancel={() => {
            setSaid(null);
            setMaking(false);
          }}
          onMade={(answer) => {
            setMade(answer);
            setMaking(false);
          }}
          onSettled={settle}
          projects={projects}
          said={said?.about === null ? said : null}
        />
      ) : null}
      {made === null ? null : (
        <NewToken
          made={made}
          onDone={() => {
            setMade(null);
          }}
        />
      )}
      {why === null ? null : (
        <div className="flex flex-col items-start gap-3" role="alert">
          <p className="text-muted text-sm">{why}</p>
          <Refresh label="Try again" onRefresh={refreshTokens} />
        </div>
      )}
      <section
        aria-label="Agents with a token"
        className="outline-none"
        ref={list}
        tabIndex={-1}
        {...still}
      >
        <TokenList
          isAsking={tokens === null && why === null}
          onSettled={settle}
          projects={projects}
          said={said}
          tokens={tokens}
        />
      </section>
    </TabSection>
  );
};
