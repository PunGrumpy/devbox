import { hub } from "@/components/factory-hub";
import type { FleetAccount } from "@/lib/accounts";
import { agentsLeftOut, noAgentsFrom, silentSentences } from "@/lib/agents";
import type { fleetAgentsView, FleetAgent } from "@/lib/agents";
import { countText } from "@/lib/count";
import { signsInFirst } from "@/lib/factory";
import type { Machine } from "@/lib/machines";

type View = ReturnType<typeof fleetAgentsView>;

/** That the address names a machine the hub does not know. */
export const Unknown = ({ name }: { name: string | null }) =>
  name === null ? null : (
    <p className="mb-4 max-w-(--measure) leading-normal wrap-anywhere">{`The hub knows no machine called “${name}”, so this shows every machine.`}</p>
  );

/** Which machines and agents are not among what the page shows, and why. */
export const Silent = ({ left, view }: { left: number; view: View }) => {
  const leftOut = agentsLeftOut(view.machines);

  return (
    <>
      {left === 0 ? null : (
        <p className="text-muted mt-4 max-w-(--measure) leading-normal">
          {left === 1
            ? "1 more machine shows no agent, and has no place on the floor."
            : `${countText(left)} more machines show no agent, and have no place on the floor.`}
        </p>
      )}
      {leftOut === null ? null : (
        <p className="text-muted mt-4 max-w-(--measure) leading-normal">
          {leftOut}
        </p>
      )}
      {view.machine !== null || view.silent.length === 0 ? null : (
        <details className="text-muted mt-4 max-w-(--measure) leading-normal">
          <summary className="hover:text-fg relative w-fit cursor-pointer transition-[color] duration-(--speed-quick) ease-out after:absolute after:-inset-x-1 after:-inset-y-2 pointer-coarse:after:-inset-y-3">
            {noAgentsFrom(view.silent)}
          </summary>
          <div className="mt-2 flex flex-col gap-2">
            {silentSentences(view.silent).map((sentence) => (
              <p key={sentence}>{sentence}</p>
            ))}
          </div>
        </details>
      )}
    </>
  );
};

interface AccountsPartProps {
  accounts: readonly FleetAccount[];
  hand: FleetAgent | undefined;
  machines: readonly Machine[];
  maySignIn: boolean;
  shown: readonly Machine[];
}

/** What is left of the limits of the accounts on the machines that are `shown`. */
export const AccountsPart = ({
  accounts,
  hand,
  machines,
  maySignIn,
  shown,
}: AccountsPartProps) => {
  const { Accounts } = hub();

  const home = machines.find(({ name }) => name === hand?.machine);

  if (accounts.length === 0) {
    return null;
  }

  const out =
    hand === undefined || home === undefined || !maySignIn
      ? null
      : signsInFirst(hand, home);

  return (
    <div className="factory-accounts">
      <Accounts
        accounts={accounts}
        elsewhere={
          home === undefined || out === null
            ? null
            : [home.name, out.id].join("\n")
        }
        machines={shown}
      />
    </div>
  );
};
