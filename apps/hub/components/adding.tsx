"use client";

import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { PropsWithChildren, RefObject } from "react";

import { PRIMARY } from "@/components/frame";
import { CloseIcon, TickMark } from "@/components/icons";
import { Retry, TEXT_LINK } from "@/components/list";
import { Skeleton, Word } from "@/components/skeleton-parts";
import { addingStore } from "@/lib/adding";
import type { Adding, AddPhase } from "@/lib/adding";
import { AroundContext } from "@/lib/around";
import type { Snapshot } from "@/lib/machines";
import { addTitle } from "@/lib/market-ids";
import type { EntryId } from "@/lib/market-ids";
import { focusPage, isFocusLost } from "@/lib/page-focus";
import { createPart } from "@/lib/part";
import type { ProjectsState } from "@/lib/projects-store";

/** What a person is adding now, by entry. */
export const useAddings = () =>
  useSyncExternalStore(
    addingStore.subscribe,
    addingStore.getAddings,
    addingStore.getServerAddings
  );

interface AddLinkProps extends PropsWithChildren {
  id: EntryId;
  /** The machine the dialog picks first, or none in particular. */
  machine?: string;
}

/** What opens the add dialog from a page that lacks the thing. */
export const AddLink = ({ children, id, machine }: AddLinkProps) => (
  <button
    className={TEXT_LINK}
    onClick={() => {
      addingStore.open(id, machine);
    }}
    type="button"
  >
    {children}
  </button>
);

const formPart = createPart(
  async () => await import("@/components/add-dialog")
);

const useForm = () =>
  useSyncExternalStore(
    formPart.subscribe,
    formPart.getState,
    formPart.getServerState
  );

/** What the forms in the dialog need of the page. */
export interface AddAbout {
  readonly now: number;
  readonly projects: ProjectsState;
  readonly snapshot: Pick<
    Snapshot,
    "enroll" | "generatedAt" | "key" | "machines"
  >;
}

const Coming = () => (
  <div aria-busy="true" className="flex flex-col gap-4 p-4 text-sm" inert>
    <Word letters={28} />
    <Skeleton className="rounded-panel h-24 w-full" />
    <Word letters={18} />
  </div>
);

const Done = ({ onClose, said }: { onClose: () => void; said: string }) => {
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    close.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="flex flex-col gap-6 p-4">
      <output className="flex items-start gap-3 text-sm">
        <TickMark className="mt-1 size-3 shrink-0" />
        <span className="min-w-0 wrap-anywhere">{said}</span>
      </output>
      <div className="flex justify-end">
        <button className={PRIMARY} onClick={onClose} ref={close} type="button">
          Close
        </button>
      </div>
    </div>
  );
};

const settled = async (dialog: HTMLDialogElement) => {
  await Promise.allSettled(
    dialog.getAnimations().map(async ({ finished }) => await finished)
  );
};

const usePressBeside = (
  dialog: RefObject<HTMLDialogElement | null>,
  onPress: () => void
) => {
  const from = useRef<EventTarget | null>(null);
  const tell = useEffectEvent(onPress);

  useEffect(() => {
    const panel = dialog.current;

    const onDown = ({ target }: Event) => {
      from.current = target;
    };

    const onClick = ({ target }: Event) => {
      if (target === panel && from.current === panel) {
        tell();
      }
    };

    panel?.addEventListener("pointerdown", onDown);
    panel?.addEventListener("click", onClick);

    return () => {
      panel?.removeEventListener("pointerdown", onDown);
      panel?.removeEventListener("click", onClick);
    };
  }, [dialog]);
};

type FormPart = ReturnType<typeof useForm>;

interface BodyProps extends AddAbout {
  form: FormPart;
  id: EntryId;
  machine: string | null;
}

const Body = ({ form, ...rest }: BodyProps) => {
  switch (form.kind) {
    case "coming": {
      return <Coming />;
    }

    case "failed": {
      return (
        <div className="p-4">
          <Retry
            onRetry={() => {
              void formPart.again();
            }}
          >
            The form did not load.
          </Retry>
        </div>
      );
    }

    case "there": {
      return <form.part.AddForm {...rest} />;
    }

    default: {
      return form satisfies never;
    }
  }
};

interface AddDialogProps extends AddAbout {
  adding: Adding;
  id: EntryId;
}

const AddDialog = ({ adding, id, ...about }: AddDialogProps) => {
  const { at, machine, phase } = adding;
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const isTyped = useRef(false);
  const form = useForm();
  const [done, setDone] = useState<string | null>(null);
  const isHeld = phase === "held";

  const around = useMemo(
    () => ({
      close: addingStore.close,
      isShown: () => addingStore.getAddings().get(id)?.at === "open",
      onDone: (said: string) => {
        setDone(said);
        addingStore.report(id, "done");
      },
      onPhase: (next: AddPhase) => {
        addingStore.report(id, next);
      },
    }),
    [id]
  );

  useLayoutEffect(() => {
    const panel = dialog.current;

    if (panel === null) {
      return;
    }

    if (at === "open") {
      if (!panel.open) {
        panel.showModal();
        panel.focus({ preventScroll: true });
      }

      return;
    }

    if (panel.open) {
      panel.close();
    }

    const leave = async () => {
      await settled(panel);
      addingStore.gone(id);
    };

    void leave();
  }, [at, id]);

  const close = () => {
    if (!isHeld) {
      addingStore.close();
    }
  };

  usePressBeside(dialog, () => {
    if (!isTyped.current) {
      close();
    }
  });

  return (
    <dialog
      aria-labelledby={title}
      className="add bg-surface text-fg rounded-frame overflow-hidden font-sans outline-none"
      onCancel={(event) => {
        if (event.target === event.currentTarget) {
          event.preventDefault();
          close();
        }
      }}
      onClose={(event) => {
        if (event.target !== event.currentTarget) {
          return;
        }

        if (!around.isShown()) {
          const isStillIn = event.currentTarget.contains(
            document.activeElement
          );

          if (isStillIn || isFocusLost()) {
            focusPage();
          }

          return;
        }

        if (isHeld) {
          event.currentTarget.showModal();
        } else {
          addingStore.close();
        }
      }}
      onInput={() => {
        isTyped.current = true;
      }}
      ref={dialog}
      tabIndex={-1}
    >
      <div className="add-body flex flex-col">
        <div className="bg-surface sticky top-0 z-2 flex items-center gap-3 px-4 pt-4 pb-1">
          {form.kind === "there" ? (
            <form.part.EntryTile id={id} size={40} />
          ) : (
            <Skeleton className="size-10 rounded-(--radius-icon)" />
          )}
          <h2 className="font-heading min-w-0 flex-1 text-sm" id={title}>
            {addTitle(id)}
          </h2>
          <span aria-hidden="true" className="size-10 shrink-0" />
        </div>
        <AroundContext value={around}>
          {done === null ? (
            <Body {...about} form={form} id={id} machine={machine} />
          ) : (
            <Done onClose={close} said={done} />
          )}
        </AroundContext>
        {isHeld ? null : (
          <button
            aria-label="Close"
            className="text-muted hover:text-fg hover:bg-fg/8 absolute top-4 right-3 z-3 grid size-10 cursor-pointer place-items-center rounded-full transition-[color,background-color] duration-(--speed-quick)"
            onClick={close}
            type="button"
          >
            <CloseIcon className="size-3.5" />
          </button>
        )}
      </div>
    </dialog>
  );
};

/**
 * The dialogs of what a person adds, over whichever page asked for one. One that was closed while its
 * form waits for an answer stays here with it, and the page of its entry says so.
 */
export const AddDialogs = (about: AddAbout) => {
  const addings = useAddings();

  useEffect(() => addingStore.clear, []);

  return [...addings].map(([id, adding]) => (
    <AddDialog
      {...about}
      adding={adding}
      id={id}
      key={`${id} ${adding.turn}`}
    />
  ));
};
