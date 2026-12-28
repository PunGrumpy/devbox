import {
  ACCOUNT_CARD,
  ACCOUNT_CARDS,
  AccountsBox,
  FIRST_ACCOUNTS,
} from "@/components/accounts";
import {
  WORK_ABOUT,
  WORK_LINE,
  WORK_ROW,
  WORK_SINCE,
  WORK_WORDS,
} from "@/components/agents";
import { IconTile } from "@/components/brand";
import { CARD } from "@/components/frame";
import { useIsPhone } from "@/components/is-phone";
import { Toolbar } from "@/components/list";
import {
  SearchBox,
  Skeleton,
  TabWords,
  Word,
} from "@/components/skeleton-parts";
import { AGENT_TABS, agentTabs } from "@/lib/agents";
import type { AgentStatus } from "@/lib/agents";
import { FEW, fadeAt } from "@/lib/skeleton";

const LIMITS = ["session", "weekly"];

/** The accounts that have not come, `count` cards of them. */
export const AccountWords = ({ count }: { count: number }) => (
  <AccountsBox>
    <div className={ACCOUNT_CARDS}>
      {Array.from({ length: count }, (_, index) => (
        <div className={ACCOUNT_CARD} key={index}>
          <span className="flex items-center gap-2 text-sm">
            <Skeleton className="size-4" />
            <Word letters={8} />
          </span>
          {LIMITS.map((limit) => (
            <span
              className="grid grid-cols-[3.25rem_minmax(0,1fr)_4ch_5rem] gap-2 text-xs"
              key={limit}
            >
              <Word letters={6} />
              <span className="flex items-center">
                <span className="skeleton h-1 w-full" />
              </span>
            </span>
          ))}
        </div>
      ))}
    </div>
  </AccountsBox>
);

/** The Agents page before the hub answers: its accounts, but on a phone, then its tabs and its rows. */
export const AgentsSkeleton = ({ status }: { status: AgentStatus | null }) => (
  <>
    {useIsPhone() ? null : <AccountWords count={FIRST_ACCOUNTS} />}
    <TabWords
      counted
      current={status ?? "all"}
      tabs={agentTabs([], status).map(({ key }) => ({
        key,
        label: AGENT_TABS[key],
      }))}
    />
    <Toolbar>
      <SearchBox>Search agents</SearchBox>
    </Toolbar>
    <div>
      <span className="mb-2 block text-xs">
        <Word letters={10} />
      </span>
      <div className={`divide-line @container divide-y ${CARD}`}>
        {FEW.map((name, index) => (
          <div
            className={WORK_ROW}
            key={name}
            style={fadeAt(index, FEW.length)}
          >
            <IconTile>
              <Skeleton className="size-4" />
            </IconTile>
            <div className={WORK_WORDS}>
              <div className={WORK_LINE}>
                <span className="min-w-0 flex-1 text-sm">
                  <Word letters={name + 14} />
                </span>
                <span className={`text-xs ${WORK_SINCE}`} />
              </div>
              <div className={WORK_ABOUT}>
                <Word letters={name + 6} />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  </>
);
