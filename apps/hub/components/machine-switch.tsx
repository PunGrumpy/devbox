import { Dot } from "@/components/frame";
import { UpDownIcon } from "@/components/icons";
import { Select } from "@/components/select";
import type { Option } from "@/components/select";
import { machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { router, scopedTo, scopeOf } from "@/lib/route";
import type { Route } from "@/lib/route";

const ALL = "";

const ICON = <UpDownIcon className="text-label size-3.5 shrink-0" />;

interface MachineSwitchProps {
  machines: readonly Machine[];
  route: Route;
  /** The machine the page shows, as the hub knows its name, when the page is a machine's. */
  viewing: string | null;
}

/**
 * Which machine the page is about, or all of them, at the head of the top bar. Choosing another
 * opens the same page for it, as `scopedTo` says. A name the hub does not know shows as chosen,
 * after All machines and with no state, so choosing All machines leaves it.
 */
export const MachineSwitch = ({
  machines,
  route,
  viewing,
}: MachineSwitchProps) => {
  const scope = scopeOf(route);

  const named =
    scope.of === "machine"
      ? (viewing ?? machineNamed(machines, scope.name)?.name ?? null)
      : null;

  const unknown: readonly Option[] =
    scope.of === "machine" && named === null
      ? [{ label: scope.name, value: scope.name }]
      : [];

  return (
    <Select
      className="text-ink press hover:bg-wash data-open:bg-wash inline-flex h-7.5 max-w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-full pr-2 pl-2.5"
      icon={ICON}
      label="Machine"
      labelShown={false}
      onChoose={(chosen) => {
        router.navigate(scopedTo(route, chosen === ALL ? null : chosen));
      }}
      options={[
        { label: "All machines", value: ALL },
        ...unknown,
        ...machines.map(({ name, state }) => ({
          label: name,
          mark: <Dot state={state} />,
          value: name,
        })),
      ]}
      setApart
      value={scope.of === "machine" ? (named ?? scope.name) : ALL}
    />
  );
};
