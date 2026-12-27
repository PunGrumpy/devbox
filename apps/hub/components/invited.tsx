"use client";

import { useEffect, useState } from "react";

import { ACTION, PRIMARY } from "@/components/frame";
import { Gate, GateWords, useGitHub } from "@/components/gate";
import { describeGitHubError, isNotAllowed, takeGitHubError } from "@/lib/auth";
import { inviteLink } from "@/lib/invite-link";
import type { HeldInvite } from "@/lib/invite-link";
import { requestStanding } from "@/lib/invite-standing";
import type { Standing } from "@/lib/invite-standing";
import type { InviteLook } from "@/lib/invites";
import { ROLE_LABEL } from "@/lib/roles";
import type { Role } from "@/lib/roles";
import { refreshAfterChange } from "@/lib/store";

const MAY = {
  member:
    "As a Member you see its machines, projects and databases, read logs, deploy and roll back.",
  owner: "As an Owner you do everything on it, and let other people in.",
  viewer: "As a Viewer you see its machines, projects and databases.",
} satisfies Record<Role, string>;

const invitedBy = ({ by }: InviteLook) =>
  `${by ?? "An owner"} invited you to ${window.location.host}`;

const openHub = async () => {
  await refreshAfterChange();
  inviteLink.drop();
};

const OpenHub = ({ className }: { className: string }) => (
  <button
    className={className}
    onClick={() => {
      void openHub();
    }}
    type="button"
  >
    Open the hub
  </button>
);

interface OtherAccountProps {
  className: string;
  going: boolean;
  look: InviteLook;
  start: ReturnType<typeof useGitHub>["start"];
}

const OtherAccount = ({ className, going, look, start }: OtherAccountProps) => (
  <button
    className={className}
    disabled={going}
    onClick={() => {
      inviteLink.want();
      void start({ pick: { login: look.login }, signOut: true });
    }}
    type="button"
  >
    Use another account
  </button>
);

type SignedOutStanding = Extract<Standing, { kind: "signed-out" }>;

const SignedOut = ({
  look,
  refused,
}: Omit<SignedOutStanding, "kind"> & { refused: string | null }) => {
  const { login } = look;
  const isWrong = isNotAllowed(refused);

  const { going, problem, start } = useGitHub(
    isWrong && login !== null
      ? `GitHub signed you in as another account. This invite is for ${login}.`
      : describeGitHubError(refused)
  );

  return (
    <GateWords
      acts={
        <button
          className={PRIMARY}
          disabled={going}
          onClick={() => {
            inviteLink.want();
            void start(isWrong ? { pick: { login } } : {});
          }}
          type="button"
        >
          {going ? "Signing in…" : "Sign in with GitHub"}
        </button>
      }
      problem={problem}
      title={invitedBy(look)}
    >
      <p>{MAY[look.role]}</p>
      {login === null ? null : <p>{`Sign in as ${login}.`}</p>}
    </GateWords>
  );
};

const Ready = ({
  login,
  look,
  onJoin,
}: Omit<Extract<Standing, { kind: "ready" }>, "kind"> & {
  onJoin: () => void;
}) => {
  const { going, problem, start } = useGitHub();

  return (
    <GateWords
      acts={
        <>
          <button
            className={PRIMARY}
            disabled={going}
            onClick={onJoin}
            type="button"
          >
            Accept the invite
          </button>
          <OtherAccount
            className={ACTION}
            going={going}
            look={look}
            start={start}
          />
        </>
      }
      problem={problem}
      title={invitedBy(look)}
    >
      <p>{MAY[look.role]}</p>
      <p>{`You are signed in as ${login}.`}</p>
    </GateWords>
  );
};

const Other = ({
  isMember,
  login,
  look,
}: Omit<Extract<Standing, { kind: "other-account" }>, "kind">) => {
  const { going, problem, start } = useGitHub();

  return (
    <GateWords
      acts={
        <>
          <OtherAccount
            className={PRIMARY}
            going={going}
            look={look}
            start={start}
          />
          {isMember ? <OpenHub className={ACTION} /> : null}
        </>
      }
      problem={problem}
      title={
        look.login === null
          ? "This invite is for another account"
          : `This invite is for ${look.login}`
      }
    >
      <p>{`You are signed in as ${login}.`}</p>
    </GateWords>
  );
};

type Shown = Exclude<Standing, { kind: "in" }>;

interface StandingWordsProps {
  onAgain: () => void;
  onJoin: () => void;
  refused: string | null;
  standing: Shown;
}

const StandingWords = ({
  onAgain,
  onJoin,
  refused,
  standing,
}: StandingWordsProps) => {
  switch (standing.kind) {
    case "gone": {
      return (
        <GateWords
          acts={<OpenHub className={ACTION} />}
          title="This invite cannot be used"
        >
          <p>
            It may have been used, withdrawn or replaced, or be more than 3 days
            old. Ask for a new one.
          </p>
        </GateWords>
      );
    }

    case "member": {
      return (
        <GateWords
          acts={<OpenHub className={PRIMARY} />}
          title="You may use this hub already"
        >
          <p>
            {standing.role === undefined
              ? `You are signed in as ${standing.login}.`
              : `You are signed in as ${standing.login}, with the role of ${ROLE_LABEL[standing.role]}.`}{" "}
            The invite is still open.
          </p>
        </GateWords>
      );
    }

    case "other-account": {
      return <Other {...standing} />;
    }

    case "ready": {
      return <Ready {...standing} onJoin={onJoin} />;
    }

    case "signed-out": {
      return <SignedOut look={standing.look} refused={refused} />;
    }

    case "unread": {
      return (
        <GateWords
          acts={
            <>
              <button className={PRIMARY} onClick={onAgain} type="button">
                Try again
              </button>
              <OpenHub className={ACTION} />
            </>
          }
          problem={standing.message}
          title="The invite did not open"
        />
      );
    }

    default: {
      return standing satisfies never;
    }
  }
};

/** What somebody sees who opened an invite's link, until it is used or they go on without it. */
export const Invited = ({ held }: { held: HeldInvite }) => {
  const { token } = held;
  const [asked, setAsked] = useState({ isWanted: held.isWanted, turn: 0 });
  const [standing, setStanding] = useState<Shown | null>(null);
  const [refused, setRefused] = useState<string | null>(null);

  useEffect(() => {
    let current = true;

    const ask = async () => {
      const found: Standing = await requestStanding({
        token,
        isWanted: asked.isWanted,
      });

      if (current) {
        if (found.kind === "in") {
          await openHub();
        } else {
          setRefused(takeGitHubError());
          setStanding(found);
        }
      }
    };

    void ask();

    return () => {
      current = false;
    };
  }, [asked, token]);

  const askAgain = (isWanted: boolean) => {
    setStanding(null);
    setAsked(({ turn }) => ({ isWanted, turn: turn + 1 }));
  };

  return (
    <Gate>
      {standing === null ? (
        <output className="text-muted mt-6 text-sm">
          {asked.isWanted ? "Letting you in…" : "Reading the invite…"}
        </output>
      ) : (
        <StandingWords
          onAgain={() => {
            askAgain(asked.isWanted);
          }}
          onJoin={() => {
            askAgain(true);
          }}
          refused={refused}
          standing={standing}
        />
      )}
    </Gate>
  );
};
