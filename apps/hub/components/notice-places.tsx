"use client";

import { useId, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode, Ref, RefObject } from "react";
import { flushSync } from "react-dom";

import { Ask, useAnchor, useFocusBack } from "@/components/actions";
import { Command } from "@/components/command";
import { ActionRow, ARRIVE, Input, Tick } from "@/components/form";
import {
  ACTION,
  BusyLabel,
  CARD,
  CardFoot,
  EmptyCard,
  PRIMARY,
  Section,
  SMALL_ACTION,
  SMALL_PRIMARY,
  SMALL_QUIET,
  UNDERLINED_LINK,
} from "@/components/frame";
import { Refusal, SeverityMark } from "@/components/mark";
import { Refresh } from "@/components/pages";
import { RoleNote } from "@/components/role";
import { Setting, SettingCard } from "@/components/setting";
import { howToSet } from "@/lib/hub-settings";
import type { HubSettings } from "@/lib/hub-settings";
import { DOCS, INTEGRATIONS } from "@/lib/integrations";
import { ago } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import {
  addressProblem,
  FIRST_KINDS,
  freeName,
  hearsText,
  KIND_WORDS,
  leftUnheard,
  MAX_PLACES,
  nameProblem,
  NOTICE_KINDS,
  placesText,
  removalQuestion,
  requestPlace,
  requestRemoval,
  requestTest,
  serviceAt,
  settingsKinds,
  STORE_KEY_COMMAND,
  troubleOf,
} from "@/lib/notice-places";
import type {
  NoticeKind,
  NoticePlace,
  NoticeService,
  Saved,
} from "@/lib/notice-places";
import { noticePlacesStore } from "@/lib/notice-places-store";
import { router } from "@/lib/route";
import { getNow, getServerNow, markSignedOut, subscribe } from "@/lib/store";

interface Hint {
  readonly href: string;
  readonly how: string;
  readonly link: string;
  readonly placeholder: string;
}

const HINTS: Readonly<Record<NoticeService, Hint>> = {
  discord: {
    how: "In a channel’s settings, under Integrations, make a webhook and copy its URL.",
    href: "https://discord.com/safety/using-webhooks-and-embeds",
    link: "Discord’s guide",
    placeholder: "https://discord.com/api/webhooks/…",
  },
  ntfy: {
    how: "Subscribe to a topic on your phone and put its address here. Give it a long name: anyone who guesses it can read along.",
    href: "https://docs.ntfy.sh/publish/",
    link: "ntfy’s guide",
    placeholder: "https://ntfy.sh/…",
  },
  slack: {
    how: "Add an incoming webhook to a channel and copy its URL.",
    href: "https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/",
    link: "Slack’s guide",
    placeholder: "https://hooks.slack.com/services/…",
  },
  webhook: {
    how: "Any address that takes a POST. It gets the sentence as plain text.",
    href: `${DOCS}/notices.md#what-the-hub-sends`,
    link: "What it gets",
    placeholder: "https://…",
  },
};

interface Said {
  readonly about: string | null;
  readonly isFine: boolean;
  readonly message: string;
}

type Outcome = Awaited<ReturnType<typeof requestRemoval | typeof requestTest>>;

interface News {
  readonly message: string;
  readonly service: NoticeService;
}

const toggled = (kinds: readonly NoticeKind[], kind: NoticeKind) =>
  kinds.includes(kind)
    ? kinds.filter((each) => each !== kind)
    : [...kinds, kind];

interface KindPickerProps {
  busy: boolean;
  kinds: readonly NoticeKind[];
  onToggle: (kind: NoticeKind) => void;
}

const KindPicker = ({ busy, kinds, onToggle }: KindPickerProps) => (
  <fieldset className="@container min-w-0" disabled={busy}>
    <legend className="text-muted mb-2 text-sm">Hears about</legend>
    <div className="grid gap-2 @md:grid-cols-2">
      {NOTICE_KINDS.map((kind) => (
        <Tick
          key={kind}
          label={KIND_WORDS[kind].label}
          on={kinds.includes(kind)}
          onPress={() => {
            onToggle(kind);
          }}
          why={KIND_WORDS[kind].why}
        />
      ))}
    </div>
  </fieldset>
);

interface AddressHintProps {
  keeps: boolean;
  service: NoticeService;
}

const AddressHint = ({ keeps, service }: AddressHintProps) => {
  const { how, href, link } = HINTS[service];

  return (
    <>
      <span>
        {keeps ? "Leave it empty to keep the address it has." : how}{" "}
        <a
          className={UNDERLINED_LINK}
          href={href}
          rel="noreferrer"
          target="_blank"
        >
          {link}
        </a>
      </span>
      <span>The hub keeps the address, and no page shows it again.</span>
    </>
  );
};

interface PlaceFormProps {
  canSave: boolean;
  onClose: (() => void) | null;
  onRefused?: () => Promise<void>;
  onSaved: (
    saved: Extract<Saved, { kind: "no-key" | "saved" }>
  ) => Promise<void>;
  onSignedOut: () => void;
  others: readonly NoticePlace[];
  place: NoticePlace | null;
  ref?: Ref<HTMLFormElement>;
  service: NoticeService;
}

type Phase =
  | { readonly kind: "idle" | "sending" | "tried" }
  | {
      readonly address: boolean;
      readonly kind: "refused";
      readonly why: string;
    };

interface AddressFieldProps extends Pick<PlaceFormProps, "place" | "service"> {
  id: string;
  onChange: (typed: string) => void;
  phase: Phase;
  problem: string | null;
  value: string;
}

const AddressField = ({
  id,
  onChange,
  phase,
  place,
  problem,
  service,
  value,
}: AddressFieldProps) => {
  const refused = phase.kind === "refused" && phase.address ? phase.why : null;

  return (
    <Input
      gives
      hint={
        <AddressHint
          keeps={place !== null && troubleOf(place) === null}
          service={service}
        />
      }
      id={id}
      label={place === null ? "Webhook address" : "New address"}
      onChange={onChange}
      placeholder={HINTS[service].placeholder}
      problem={refused ?? problem ?? undefined}
      secret
      shown={refused !== null || phase.kind === "tried"}
      value={value}
    />
  );
};

const problemsOf = (
  { address, name }: { readonly address: string; readonly name: string },
  {
    others,
    place,
    service,
  }: Pick<PlaceFormProps, "others" | "place" | "service">
) => ({
  address:
    place !== null && address === "" ? null : addressProblem(address, service),
  name: nameProblem(name, others),
});

const noteOf = (
  phase: Phase,
  { hasAddress, name }: { readonly hasAddress: boolean; readonly name: string }
) => {
  if (phase.kind === "refused" && !phase.address) {
    return <Refusal>{phase.why}</Refusal>;
  }

  if (!hasAddress) {
    return null;
  }

  return phase.kind === "sending" ? (
    <output>{`Waiting for ${name} to take a test. It has 10 seconds.`}</output>
  ) : (
    "A test goes there first. Nothing is saved until it arrives."
  );
};

// WARNING: an address is in this component's state alone. It must reach no store, page address or log.
const PlaceForm = ({
  canSave,
  onClose,
  onRefused,
  onSaved,
  onSignedOut,
  others,
  place,
  ref,
  service,
}: PlaceFormProps) => {
  const id = useId();
  const { name: serviceName } = INTEGRATIONS[service];
  const isNew = place === null;
  const [address, setAddress] = useState("");

  const [name, setName] = useState(
    place?.name ?? freeName(serviceName, others)
  );

  const [kinds, setKinds] = useState<readonly NoticeKind[]>(
    place?.kinds ?? FIRST_KINDS
  );

  const newerKinds = place?.newerKinds ?? [];
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const sending = phase.kind === "sending";
  const hearsNothing = kinds.length === 0 && newerKinds.length === 0;
  const problems = problemsOf({ address, name }, { others, place, service });
  const isAimed = address.trim() !== "";
  const button = useRef<HTMLButtonElement>(null);

  useFocusBack(button, sending);

  const idOf = (part: "address" | "name") => `${id}-${part}`;

  const goTo = (part: "address" | "name") => {
    document.querySelector<HTMLElement>(`#${CSS.escape(idOf(part))}`)?.focus();
  };

  const save = async () => {
    const wrong = (["address", "name"] as const).find(
      (part) => problems[part] !== null
    );

    if (wrong !== undefined) {
      flushSync(() => {
        setPhase({ kind: "tried" });
      });
      goTo(wrong);

      return;
    }

    setPhase({ kind: "sending" });

    const wanted = { kinds: [...kinds, ...newerKinds], name: name.trim() };

    const outcome = await requestPlace(
      place,
      isAimed ? { ...wanted, address: address.trim() } : wanted
    );

    if (!outcome.ok) {
      setPhase({ address: false, kind: "refused", why: outcome.message });

      if (outcome.signedOut) {
        onSignedOut();
      } else {
        await onRefused?.();
      }

      return;
    }

    if (outcome.value.kind === "not-sent") {
      const { why } = outcome.value;

      flushSync(() => {
        setPhase({ address: true, kind: "refused", why });
      });
      goTo("address");

      return;
    }

    setAddress("");
    await onSaved(outcome.value);
    setPhase({ kind: "idle" });
  };

  const isTested = isAimed || isNew;

  return (
    <form
      aria-label={isNew ? `Connect ${serviceName}` : `Change ${place.name}`}
      className={isNew ? `${CARD} ${ARRIVE}` : "text-sm"}
      onSubmit={(event) => {
        event.preventDefault();

        if (!sending) {
          void save();
        }
      }}
      ref={ref}
    >
      <div className="flex flex-col gap-4 p-4">
        {canSave ? (
          <AddressField
            id={idOf("address")}
            onChange={(typed) => {
              setAddress(typed);
              setPhase({ kind: "idle" });
            }}
            phase={phase}
            place={place}
            problem={problems.address}
            service={service}
            value={address}
          />
        ) : null}
        <Input
          gives
          id={idOf("name")}
          label="Name"
          onChange={(typed) => {
            setName(typed);
            setPhase({ kind: "idle" });
          }}
          placeholder={serviceName}
          problem={problems.name ?? undefined}
          shown={phase.kind === "tried"}
          value={name}
        />
        <KindPicker
          busy={sending}
          kinds={kinds}
          onToggle={(kind) => {
            setKinds((was) => toggled(was, kind));
          }}
        />
        <p className="text-muted text-xs">
          Every place also hears when the hub cannot save its checks.
        </p>
      </div>
      <CardFoot
        note={
          hearsNothing
            ? "Choose at least one thing it hears about."
            : noteOf(phase, {
                hasAddress: isTested,
                name: serviceName,
              })
        }
      >
        {onClose === null ? null : (
          <button
            className={ACTION}
            disabled={sending}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
        )}
        <button
          aria-busy={sending}
          className={PRIMARY}
          disabled={sending || hearsNothing}
          ref={button}
          type="submit"
        >
          <BusyLabel
            busy={sending}
            idle={isTested ? "Send a test and save" : "Save"}
            working={isTested ? "Sending a test…" : "Saving…"}
          />
        </button>
      </CardFoot>
    </form>
  );
};

const openIn = (form: RefObject<HTMLFormElement | null>, open: () => void) => {
  flushSync(open);
  form.current?.querySelector("input")?.focus();
};

const NoStoreKey = ({ onAgain }: { onAgain: () => Promise<void> }) => (
  <div className={`${CARD} ${ARRIVE}`} role="alert">
    <div className="flex flex-col gap-3 p-4 text-sm">
      <p>
        This hub has no key to seal an address with yet, so it cannot keep one.
        Run this once in the hub’s checkout.
      </p>
      <Command text={STORE_KEY_COMMAND} />
      <p className="text-muted">
        It sets HUB_STORE_KEY, a secret of the hub’s Worker.
      </p>
    </div>
    <CardFoot>
      <Refresh label="Check again" onRefresh={onAgain} />
    </CardFoot>
  </div>
);

interface PlaceProps {
  canSave: boolean;
  now: number;
  onRefused: (place: NoticePlace) => Promise<void>;
  onSaid: (said: Said | null) => void;
  onSettled: (
    outcome: Outcome,
    about: NoticePlace,
    removed: string | null
  ) => Promise<void>;
  onSaved: PlaceFormProps["onSaved"];
  onSignedOut: () => void;
  place: NoticePlace;
  places: readonly NoticePlace[];
  said: Said | null;
  settings: HubSettings | null;
}

const LastSend = ({
  now,
  place: { last },
}: Pick<PlaceProps, "now" | "place">) => {
  if (last === null) {
    return "No notice has gone there yet.";
  }

  return last.trouble === null ? (
    `The last notice arrived ${ago(last.at, now)}.`
  ) : (
    <span className="text-fg flex items-start gap-2">
      <SeverityMark severity="warning" />
      <span className="min-w-0 wrap-anywhere">
        {`${last.trouble} That was ${ago(last.at, now)}.`}
      </span>
    </span>
  );
};

const RemovePlace = ({
  onSettled,
  place,
  places,
  settings,
}: Pick<PlaceProps, "onSettled" | "place" | "places" | "settings">) => {
  const [phase, setPhase] = useState<"asking" | "idle" | "sending">("idle");
  const { attach, element, ref } = useAnchor();
  const sending = phase === "sending";

  useFocusBack(ref, phase !== "idle");

  const remove = async () => {
    setPhase("sending");

    const outcome = await requestRemoval(place);

    await onSettled(
      outcome,
      place,
      outcome.ok ? `Removed ${place.name}.` : null
    );
    setPhase("idle");
  };

  return (
    <>
      <button
        aria-busy={sending}
        aria-expanded={phase === "asking"}
        aria-label={`Remove ${place.name}`}
        className={`${SMALL_QUIET} -mr-3 ml-auto [&>.busy-label]:justify-items-end`}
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
        message={removalQuestion(
          place,
          leftUnheard(place, places, settingsKinds(settings?.notices ?? null)),
          settings !== null
        )}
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

const TestPlace = ({
  onSaid,
  onSettled,
  place,
}: Pick<PlaceProps, "onSaid" | "onSettled" | "place">) => {
  const button = useRef<HTMLButtonElement>(null);
  const [phase, setPhase] = useState<"idle" | "sending">("idle");
  const sending = phase === "sending";

  useFocusBack(button, sending);

  const test = async () => {
    setPhase("sending");
    onSaid(null);

    const outcome = await requestTest(place);

    setPhase("idle");
    await onSettled(outcome, place, null);

    if (outcome.ok && troubleOf(outcome.value) === null) {
      onSaid({ about: place.id, isFine: true, message: "The test arrived." });
    }
  };

  return (
    <button
      aria-busy={sending}
      aria-label={`Send a test to ${place.name}`}
      className={SMALL_ACTION}
      disabled={sending}
      onClick={() => {
        void test();
      }}
      ref={button}
      type="button"
    >
      <BusyLabel busy={sending} idle="Send test" working="Sending…" />
    </button>
  );
};

const Place = (props: PlaceProps) => {
  const { canSave, now, onRefused, onSaved, onSignedOut, place, places, said } =
    props;

  const may = useMay();
  const change = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [changing, setChanging] = useState(false);
  const isChanging = changing && may("change-notice-place");

  useFocusBack(change, isChanging);

  if (isChanging) {
    return (
      <li>
        <PlaceForm
          canSave={canSave}
          onClose={() => {
            setChanging(false);
          }}
          onRefused={async () => {
            await onRefused(place);
          }}
          onSaved={async (saved) => {
            await onSaved(saved);
            setChanging(false);
          }}
          onSignedOut={onSignedOut}
          others={places.filter(({ id }) => id !== place.id)}
          place={place}
          ref={form}
          service={place.service}
        />
      </li>
    );
  }

  const replaces = canSave && troubleOf(place) !== null;

  const changeButton = (
    <button
      aria-label={
        replaces
          ? `Replace the address of ${place.name}`
          : `Change ${place.name}`
      }
      className={replaces ? SMALL_PRIMARY : SMALL_ACTION}
      onClick={() => {
        openIn(form, () => {
          setChanging(true);
        });
      }}
      ref={change}
      type="button"
    >
      {replaces ? "Replace address" : "Change"}
    </button>
  );

  return (
    <li className="flex flex-col gap-3 p-4 text-sm">
      <div className="text-muted flex flex-col gap-1 text-xs leading-normal wrap-anywhere">
        <p className="font-heading text-fg text-sm">{place.name}</p>
        <p>{`${place.host}, added by ${place.addedBy}. ${hearsText(place.kinds)}`}</p>
        <div aria-live="polite">
          {said === null ? (
            <LastSend now={now} place={place} />
          ) : (
            <SaidLine said={said} />
          )}
        </div>
      </div>
      {may("change-notice-place") ? (
        <div className="flex flex-wrap items-center gap-2">
          {replaces ? changeButton : null}
          <TestPlace {...props} />
          {replaces ? null : changeButton}
          <RemovePlace {...props} />
        </div>
      ) : null}
    </li>
  );
};

const SaidLine = ({ said: { isFine, message } }: { said: Said }) =>
  isFine ? (
    <span className="text-fg">{message}</span>
  ) : (
    <Refusal>{message}</Refusal>
  );

interface NewsLineProps {
  gone: NoticePlace | null;
  news: News | null;
}

const NewsLine = ({ gone, news }: NewsLineProps) => (
  <div
    aria-live="polite"
    className={gone === null ? "sr-only" : "text-sm wrap-anywhere"}
  >
    {gone === null
      ? news?.message
      : `${gone.name} is no longer on this hub. It was removed while this page was open.`}
  </div>
);

const goneFrom = (
  places: readonly NoticePlace[],
  asked: NoticePlace | null,
  service: NoticeService
) =>
  asked?.service === service && places.every(({ id }) => id !== asked.id)
    ? asked
    : null;

const FromSettings = ({ settings }: { settings: HubSettings }) => (
  <Setting
    about={
      <span className="wrap-anywhere">
        {`${settings.notices?.host}. ${hearsText(settingsKinds(settings.notices))} ${howToSet(settings.runsOn, "DEVBOX_HUB_NOTIFY")}`}
      </span>
    }
    name="The webhook in the hub’s settings"
  >
    Set on the hub
  </Setting>
);

export interface NoticePlacesProps {
  /** What the hub sends, reads and keeps, which stands under the form that connects it. */
  access: ReactNode;
  /** Whether the hub has what it takes to keep an address. */
  canSave: boolean;
  /** Every place the hub sends notices, of any service. */
  places: readonly NoticePlace[];
  service: NoticeService;
  /** How the hub is set up, or null when it did not say. */
  settings: HubSettings | null;
}

const brokenFirst = (places: readonly NoticePlace[]) =>
  places.toSorted(
    (one, other) =>
      Number(troubleOf(other) !== null) - Number(troubleOf(one) !== null)
  );

/** Where the hub sends its notices on one service, and a form for another place there. */
export const NoticePlaces = ({
  access,
  canSave,
  places,
  service,
  settings,
}: NoticePlacesProps) => {
  const now = useSyncExternalStore(subscribe, getNow, getServerNow);
  const may = useMay();
  const page = useRef<HTMLElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const [adding, setAdding] = useState(false);
  const [lacksKey, setLacksKey] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const [news, setNews] = useState<News | null>(null);
  const [asked, setAsked] = useState<NoticePlace | null>(null);
  const { name } = INTEGRATIONS[service];
  const own = brokenFirst(places.filter((each) => each.service === service));
  const host = settings?.notices?.host;

  const fromSettings =
    settings !== null && host !== undefined && serviceAt(host) === service
      ? settings
      : null;

  const isConnected = own.length > 0 || fromSettings !== null;
  const isKeyless = lacksKey || !canSave;
  const isOpen = (adding || !isConnected) && !isKeyless;

  useFocusBack(start, adding);
  useFocusBack(page, isOpen);
  useFocusBack(page, isKeyless);

  const refreshAfter = async (about: NoticePlace) => {
    await noticePlacesStore.refresh();

    if (
      noticePlacesStore
        .getState()
        .rows?.places.some(({ id }) => id === about.id) !== true
    ) {
      page.current?.focus({ preventScroll: true });
    }
  };

  const onRefused = async (about: NoticePlace) => {
    setNews(null);
    setAsked(about);
    await refreshAfter(about);
  };

  const onSettled: PlaceProps["onSettled"] = async (
    outcome,
    about,
    removed
  ) => {
    if (!outcome.ok && outcome.signedOut) {
      markSignedOut();

      return;
    }

    setAsked(removed === null ? about : null);
    setNews(removed === null ? null : { message: removed, service });
    setSaid(
      outcome.ok
        ? null
        : { about: about.id, isFine: false, message: outcome.message }
    );
    await refreshAfter(about);
  };

  const onSaved: PlaceFormProps["onSaved"] = async (saved) => {
    if (saved.kind === "no-key") {
      setLacksKey(true);

      return;
    }

    setSaid(null);
    setNews(null);
    setAsked(null);
    await noticePlacesStore.refresh();
    setAdding(false);
    setNews({
      message: `Saved ${saved.place.name}.`,
      service: saved.place.service,
    });

    if (saved.place.service !== service) {
      router.navigate({
        integration: saved.place.service,
        kind: "integrations",
      });
    }
  };

  const checkKey = async () => {
    await noticePlacesStore.refresh();
    setLacksKey(false);
  };

  const add = () => {
    if (!may("add-notice-place")) {
      return <RoleNote ask="add-notice-place" what={`Connecting ${name}`} />;
    }

    if (isKeyless) {
      return <NoStoreKey onAgain={checkKey} />;
    }

    if (places.length >= MAX_PLACES) {
      return (
        <EmptyCard>
          {`This hub sends notices to ${placesText(MAX_PLACES)}, the most it takes. Remove one to add another.`}
        </EmptyCard>
      );
    }

    return isOpen ? (
      <PlaceForm
        canSave
        onClose={
          isConnected
            ? () => {
                setAdding(false);
              }
            : null
        }
        onSaved={onSaved}
        onSignedOut={markSignedOut}
        others={places}
        place={null}
        ref={form}
        service={service}
      />
    ) : (
      <ActionRow>
        <button
          className={ACTION}
          onClick={() => {
            openIn(form, () => {
              setAdding(true);
            });
          }}
          ref={start}
          type="button"
        >
          Add another
        </button>
      </ActionRow>
    );
  };

  return (
    <section
      aria-label={`Notices on ${name}`}
      className="flex flex-col gap-6 outline-none"
      ref={page}
      tabIndex={-1}
    >
      <NewsLine
        gone={goneFrom(places, asked, service)}
        news={news?.service === service ? news : null}
      />
      {isConnected ? (
        <Section title="Connected">
          <SettingCard>
            {own.map((place) => (
              <Place
                canSave={canSave}
                key={place.id}
                now={now}
                onRefused={onRefused}
                onSaid={setSaid}
                onSaved={onSaved}
                onSettled={onSettled}
                onSignedOut={markSignedOut}
                place={place}
                places={places}
                said={said?.about === place.id ? said : null}
                settings={settings}
              />
            ))}
            {fromSettings === null ? null : (
              <FromSettings settings={fromSettings} />
            )}
          </SettingCard>
        </Section>
      ) : null}
      {add()}
      {access}
    </section>
  );
};
