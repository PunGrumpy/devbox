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
import { MachinePicker } from "@/components/machine-picker";
import { Refusal, SeverityMark } from "@/components/mark";
import { McpCommand } from "@/components/mcp-command";
import { MoreMenu } from "@/components/more-menu";
import { Refresh } from "@/components/pages";
import { RoleNote } from "@/components/role";
import { Select } from "@/components/select";
import { Setting, SettingCard, SettingWords } from "@/components/setting";
import {
  FEW_SETTINGS,
  ShowAllRow,
  useFirstRows,
  useIsNew,
} from "@/components/show-all";
import { useStillRows } from "@/components/still-rows";
import { TabSection, TOOL_SELECT } from "@/components/tab-parts";
import {
  agentNameIn,
  chosenText,
  DEFAULT_LASTS,
  deployChoices,
  deployKey,
  endText,
  LASTS,
  lastsNamed,
  limited,
  machineChoices,
  madeText,
  NAME_PROBLEM,
  reads,
  removalQuestion,
  requestLimits,
  requestMake,
  requestRemoval,
  requestReplacement,
  toggled,
  usedText,
} from "@/lib/agent-tokens";
import type { AgentToken, Lasts, Limits, MadeToken } from "@/lib/agent-tokens";
import { agentTokensStore } from "@/lib/agent-tokens-store";
import { phaseOf, useAddPhase } from "@/lib/around";
import { MCP_ADD } from "@/lib/integrations";
import { meStore } from "@/lib/me-store";
import { useMay } from "@/lib/my-role";
import { catchFocus } from "@/lib/page-focus";
import { getServerProjects, projectsStore } from "@/lib/projects-store";
import type { ProjectsState } from "@/lib/projects-store";
import { may } from "@/lib/roles";
import {
  getHubState,
  getNow,
  getServerHubState,
  getServerNow,
  markSignedOut,
  subscribe,
} from "@/lib/store";

interface Said {
  readonly about: string | null;
  readonly message: string;
}

type Outcome = Awaited<
  ReturnType<
    | typeof requestLimits
    | typeof requestMake
    | typeof requestRemoval
    | typeof requestReplacement
  >
>;

const READS_ALL: Limits = { deploys: [], machines: "all" };

const useMachines = () => {
  const { snapshot } = useSyncExternalStore(
    subscribe,
    getHubState,
    getServerHubState
  );

  return snapshot?.machines ?? null;
};

const useFirstFocus = () => {
  const box = useRef<HTMLFormElement>(null);

  useEffect(() => {
    box.current
      ?.querySelector<HTMLElement>("input, button")
      ?.focus({ preventScroll: true });
  }, []);

  return box;
};

interface LimitsPickerProps {
  busy: boolean;
  chosen: Limits;
  had: Limits;
  onChoose: (change: (was: Limits) => Limits) => void;
  projects: ProjectsState;
}

const LimitsPicker = ({
  busy,
  chosen,
  had,
  onChoose,
  projects,
}: LimitsPickerProps) => {
  const machines = useMachines();

  return (
    <>
      <MachinePicker
        busy={busy}
        choices={machineChoices(had.machines, machines)}
        chosen={chosen.machines}
        onChoose={(next) => {
          onChoose((was) => ({ ...was, machines: next }));
        }}
      />
      <DeployPicker
        busy={busy}
        choices={deployChoices(had.deploys, projects.projects).filter(
          ({ machine }) => reads(chosen.machines, machine)
        )}
        chosen={limited(chosen).deploys}
        onToggle={(deploy) => {
          onChoose((was) => ({
            ...was,
            deploys: toggled(limited(was).deploys, deploy),
          }));
        }}
        phase={projects.phase}
      />
    </>
  );
};

interface LastsPickerProps {
  busy: boolean;
  lasts: Lasts;
  onChoose: (lasts: Lasts) => void;
}

const LastsPicker = ({ busy, lasts, onChoose }: LastsPickerProps) => (
  <div className="flex">
    <Select
      className={TOOL_SELECT}
      disabled={busy}
      label="When it ends"
      labelShown={false}
      onChoose={(value) => {
        onChoose(lastsNamed(value) ?? lasts);
      }}
      options={LASTS}
      value={lasts}
    />
  </div>
);

const IN_CARD = `${CARD} ${ARRIVE}`;

interface MakeTokenProps {
  bare?: boolean;
  onCancel: () => void;
  onMade: (made: MadeToken) => void;
  onSettled: (outcome: Outcome, about: null) => Promise<void>;
  projects: ProjectsState;
  said: Said | null;
}

const MakeToken = ({
  bare = false,
  onCancel,
  onMade,
  onSettled,
  projects,
  said,
}: MakeTokenProps) => {
  const id = useId();
  const form = useFirstFocus();
  const [typed, setTyped] = useState("");
  const [chosen, setChosen] = useState(READS_ALL);
  const [lasts, setLasts] = useState(DEFAULT_LASTS);
  const [phase, setPhase] = useState<"idle" | "sending" | "unread">("idle");
  const sending = phase === "sending";

  useFocusBack(sending);
  useAddPhase(phaseOf(sending, said !== null));

  const make = async () => {
    const name = agentNameIn(typed);

    if (name === null) {
      setPhase("unread");
      form.current?.querySelector("input")?.focus();

      return;
    }

    setPhase("sending");
    const outcome = await requestMake(name, limited(chosen), lasts);

    if (outcome.ok) {
      onMade(outcome.value);
    }

    await onSettled(outcome, null);
    setPhase("idle");
  };

  return (
    <form
      aria-label="New token"
      className={bare ? "" : IN_CARD}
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
        <LastsPicker busy={sending} lasts={lasts} onChoose={setLasts} />
        <LimitsPicker
          busy={sending}
          chosen={chosen}
          had={READS_ALL}
          onChoose={setChosen}
          projects={projects}
        />
      </div>
      <CardFoot
        note={
          said === null ? (
            chosenText(limited(chosen))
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
          disabled={
            sending || typed.trim() === "" || chosen.machines.length === 0
          }
          type="submit"
        >
          <BusyLabel busy={sending} idle="Make token" working="Making…" />
        </button>
      </CardFoot>
    </form>
  );
};

const NewToken = ({
  bare = false,
  made,
  onDone,
}: {
  bare?: boolean;
  made: MadeToken;
  onDone: () => void;
}) => {
  const id = useId();
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    catchFocus(box.current);

    if (document.activeElement === box.current) {
      box.current?.scrollIntoView({ block: "nearest" });
    }
  }, []);

  return (
    <section
      aria-describedby={`${id}-once`}
      aria-labelledby={id}
      className={`${bare ? "" : IN_CARD} outline-none`}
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
      <CardFoot
        note={
          bare
            ? "If it gets lost, replace it on its row."
            : "If it gets lost, replace it below."
        }
      >
        <button className={ACTION} onClick={onDone} type="button">
          Done
        </button>
      </CardFoot>
    </section>
  );
};

const SHOWN = 4;

const goneText = (isGone: boolean) => (isGone ? " (gone)" : "");

const deploysOf = ({ deploys }: AgentToken, { projects }: ProjectsState) => {
  const held = new Set(deploys.map(deployKey));

  return deployChoices(deploys, projects).flatMap(
    ({ isGone, key, machine, project }) =>
      held.has(key) ? [`${project} on ${machine}${goneText(isGone)}`] : []
  );
};

const readsOf = (
  { machines }: AgentToken,
  known: Parameters<typeof machineChoices>[1]
) =>
  machineChoices(machines, known).flatMap(({ isGone, name }) =>
    reads(machines, name) ? [`${name}${goneText(isGone)}`] : []
  );

const Listed = ({
  names,
  what,
}: {
  names: readonly string[];
  what: string;
}) => {
  const [isWhole, setIsWhole] = useState(false);
  const shown = isWhole ? names : names.slice(0, SHOWN);

  return (
    <span className="wrap-anywhere">
      {`${what} ${shown.join(", ")}`}
      {names.length > SHOWN ? (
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
            {isWhole ? "Show fewer" : `and ${names.length - SHOWN} more`}
          </button>
        </>
      ) : (
        "."
      )}
    </span>
  );
};

interface TokenProps {
  onMade: (made: MadeToken) => void;
  onSettled: (outcome: Outcome, about: string) => Promise<void>;
  projects: ProjectsState;
  said: Said | null;
  token: AgentToken;
}

interface EditTokenProps extends Omit<TokenProps, "onMade"> {
  had: Limits;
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
    const outcome = await requestLimits(token, limited(chosen));
    await onSettled(outcome, token.id);
    setPhase("idle");

    if (outcome.ok) {
      onClose();
    }
  };

  return (
    <li>
      <form
        aria-label={`What ${token.name} reads and deploys`}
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
        <LimitsPicker
          busy={sending}
          chosen={chosen}
          had={had}
          onChoose={setChosen}
          projects={projects}
        />
        <ActionRow
          note={
            said === null ? (
              chosenText(limited(chosen))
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
            disabled={sending || chosen.machines.length === 0}
            type="submit"
          >
            <BusyLabel busy={sending} idle="Save" working="Saving…" />
          </button>
        </ActionRow>
      </form>
    </li>
  );
};

interface ReplaceTokenProps extends Omit<TokenProps, "projects"> {
  onClose: () => void;
}

const ReplaceToken = ({
  onClose,
  onMade,
  onSettled,
  said,
  token,
}: ReplaceTokenProps) => {
  const form = useFirstFocus();
  const [lasts, setLasts] = useState(DEFAULT_LASTS);
  const [phase, setPhase] = useState<"idle" | "sending">("idle");
  const sending = phase === "sending";

  useFocusBack(sending);

  const replace = async () => {
    setPhase("sending");
    const outcome = await requestReplacement(token, lasts);

    if (outcome.ok) {
      onMade(outcome.value);
    }

    await onSettled(outcome, token.id);
    setPhase("idle");

    if (outcome.ok) {
      onClose();
    }
  };

  return (
    <li>
      <form
        aria-label={`Replace the token of ${token.name}`}
        className="flex flex-col gap-4 p-4 text-sm"
        onSubmit={(event) => {
          event.preventDefault();

          if (!sending) {
            void replace();
          }
        }}
        ref={form}
      >
        <p className="font-heading wrap-anywhere">{token.name}</p>
        <LastsPicker busy={sending} lasts={lasts} onChoose={setLasts} />
        <ActionRow
          note={
            said === null ? (
              "The new token does the same, and the one before opens nothing from then on."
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
            <BusyLabel
              busy={sending}
              idle="Replace token"
              working="Replacing…"
            />
          </button>
        </ActionRow>
      </form>
    </li>
  );
};

interface TokenFactsProps {
  projects: ProjectsState;
  token: AgentToken;
}

const TokenFacts = ({ projects, token }: TokenFactsProps) => {
  const now = useSyncExternalStore(subscribe, getNow, getServerNow);
  const machines = useMachines();
  const deploys = deploysOf(token, projects);
  const { ended } = token;

  return (
    <>
      {ended ? (
        <span className="text-fg flex items-start gap-2">
          <SeverityMark severity="warning" />
          <span className="min-w-0 wrap-anywhere">{endText(token)}</span>
        </span>
      ) : null}
      {token.machines === "all" ? (
        "Reads all machines."
      ) : (
        <Listed names={readsOf(token, machines)} what="Reads" />
      )}{" "}
      {deploys.length === 0 ? (
        "Deploys nothing."
      ) : (
        <Listed names={deploys} what="May deploy" />
      )}
      <span className="block wrap-anywhere">
        {[
          madeText(token),
          ...(ended ? [] : [endText(token)]),
          usedText(token, now),
        ].join(" ")}
      </span>
    </>
  );
};

type Opened =
  | { readonly form: "change"; readonly had: Limits }
  | { readonly form: "replace" };

interface TokenRowProps extends TokenProps {
  asked: Opened | null;
  onAsk: (asked: Opened | null) => void;
}

const TokenRow = ({
  asked,
  onAsk,
  onMade,
  onSettled,
  projects,
  said,
  token,
}: TokenRowProps) => {
  const mayChange = useMay();
  const [removal, setRemoval] = useState<"asking" | "idle" | "sending">("idle");
  const { attach, element, ref } = useAnchor();
  const opened = mayChange("change-agent-token") ? asked : null;
  const isSending = removal === "sending";

  useFocusNext(ref, opened !== null || removal !== "idle");

  const close = () => {
    onAsk(null);
  };

  const remove = async () => {
    setRemoval("sending");
    await onSettled(await requestRemoval(token), token.id);
    setRemoval("idle");
  };

  const replace = () => {
    onAsk({ form: "replace" });
  };

  if (opened?.form === "change") {
    return (
      <EditToken
        had={opened.had}
        onClose={close}
        onSettled={onSettled}
        projects={projects}
        said={said}
        token={token}
      />
    );
  }

  if (opened?.form === "replace") {
    return (
      <ReplaceToken
        onClose={close}
        onMade={onMade}
        onSettled={onSettled}
        said={said}
        token={token}
      />
    );
  }

  return (
    <Setting
      about={
        <>
          <TokenFacts projects={projects} token={token} />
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
          {token.ended ? (
            <button
              aria-label={`Replace the token of ${token.name}`}
              className={SMALL_ACTION}
              disabled={isSending}
              onClick={replace}
              type="button"
            >
              Replace
            </button>
          ) : null}
          <MoreMenu
            asking={removal === "asking"}
            busy={isSending}
            choices={[
              {
                disabled: isSending,
                key: "change",
                label: "Change",
                onSelect: () => {
                  onAsk({ form: "change", had: token });
                },
              },
              ...(token.ended
                ? []
                : [
                    {
                      disabled: isSending,
                      key: "replace",
                      label: "Replace",
                      onSelect: replace,
                    },
                  ]),
              {
                disabled: isSending,
                key: "remove",
                label: "Remove",
                onSelect: () => {
                  setRemoval("asking");
                },
              },
            ]}
            name={`the token of ${token.name}`}
            onTakeBack={() => {
              setRemoval("idle");
            }}
            ref={attach}
          />
          <Ask
            anchor={element}
            confirmLabel="Remove"
            message={removalQuestion(token)}
            onCancel={() => {
              setRemoval("idle");
            }}
            onConfirm={() => {
              void remove();
            }}
            open={removal === "asking"}
            sending={isSending}
          />
        </>
      ) : null}
    </Setting>
  );
};

const LIST_WORDS = [12, 9];

interface TokenListProps extends Omit<TokenProps, "token"> {
  isAsking: boolean;
  tokens: readonly AgentToken[] | null;
}

const NO_FORMS: ReadonlyMap<string, Opened> = new Map();

const TokenList = ({ isAsking, said, tokens, ...rest }: TokenListProps) => {
  const [forms, setForms] = useState(NO_FORMS);
  const list = useId();
  const isNew = useIsNew(tokens?.map(({ id }) => id) ?? null);

  const { shown, toggle } = useFirstRows(tokens ?? [], {
    few: FEW_SETTINGS,
    isKept: ({ id }) => isNew(id) || forms.has(id) || said?.about === id,
  });

  const ask = (id: string, asked: Opened | null) => {
    setForms((was) => {
      const others = [...was].filter(([key]) => key !== id);

      return new Map(asked === null ? others : [...others, [id, asked]]);
    });
  };

  if (tokens === null) {
    return isAsking ? <SettingWords names={LIST_WORDS} /> : null;
  }

  return tokens.length === 0 ? (
    <EmptyCard>No agent has a token of its own yet.</EmptyCard>
  ) : (
    <SettingCard id={list}>
      {shown.map((token) => (
        <TokenRow
          asked={forms.get(token.id) ?? null}
          key={token.id}
          onAsk={(asked) => {
            ask(token.id, asked);
          }}
          said={said?.about === token.id ? said : null}
          token={token}
          {...rest}
        />
      ))}
      <ShowAllRow list={list} toggle={toggle} what="tokens" />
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
/** The form that gives an agent a token, in the add dialog, and then that token, once. */
export const AddToken = ({ onClose }: { onClose: () => void }) => {
  const projects = useProjects();
  const [said, setSaid] = useState<Said | null>(null);
  const [made, setMade] = useState<MadeToken | null>(null);

  useAddPhase(made === null ? "idle" : "held");

  return made === null ? (
    <MakeToken
      bare
      onCancel={onClose}
      onMade={setMade}
      onSettled={async (outcome, about) => {
        if (!outcome.ok && outcome.signedOut) {
          markSignedOut();

          return;
        }

        setSaid(outcome.ok ? null : { about, message: outcome.message });
        await agentTokensStore.refresh();
      }}
      projects={projects}
      said={said}
    />
  ) : (
    <NewToken bare made={made} onDone={onClose} />
  );
};

interface AgentTokensProps {
  /** What New token does, where it opens the add dialog and not a form here. */
  onNew?: () => void;
}

// WARNING: a new token is in this component's state alone. It must reach no store, address or log.
/** Each agent's own token, with what it may do, and a way to give another agent one. */
export const AgentTokens = ({ onNew }: AgentTokensProps) => {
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

              if (onNew === undefined) {
                setMaking(true);
              } else {
                onNew();
              }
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
        Each token reads the machines you choose, with their services and logs,
        and deploys only the projects you choose for it.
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
          key={made.token}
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
          onMade={setMade}
          onSettled={settle}
          projects={projects}
          said={said}
          tokens={tokens}
        />
      </section>
    </TabSection>
  );
};
