# What a machine has, and one place to find more: what to build

**Status:** a study and three drawings, 2026-12-30. Nothing is built. Which of A, B or C is built is not decided. File and line numbers are of `main` at `01404926`.

**Goal:** a person sees at a glance which skills, agents, tools and apps their machines really have, and finds more themselves, with nothing forced on them.

- Prototype: `bun apps/hub/proto/build.ts skills-prototype.html` after `bun run build` in `apps/hub`, then open the file. `?v=A`, `B` or `C`, `look=dark`, `data=many`, `worst`, `few` or `none`, `find=down` for a search that is down, `open=skill,tool,agent,app` for the folds of C. `&bare` hides the bar that switches them.
- Pictures: six of them in `pictures/`.
- Every name, repo, account and machine in them is invented. The shape is real: 163 skills, 32 with a source from 13 repos, 131 without.
- Source: this folder. It is the real hub with other pages in it, so sizes and colours are the hub's own.
- **Measured** means on this machine, reading only.

## In short

1. **Build C.** The Users tab shows what is there, each kind on one line, and one **Add** finds more. Borrow one thing from A: the pane of a single skill, opened as a dialog.
2. The user's half reads the folder. It ships with `devbox update`, so most of this needs no devboxd release.
3. The machine sends a summary of 168 bytes each minute. The list of 163 skills is 48 KB, 19 KB gzipped, and goes only when it changed.
4. The folder says what is there. `skills.json` says what was chosen. `installed-skills.json` stays the only record of what devbox may take off by itself. Moving over writes nothing, so no machine can lose a skill by it.
5. Ten parts. The first four change nothing on a machine and already answer "what do I have".

## Where a person loses the thread today

Looked at with 163 skills on one machine and four machines, over the fake hub.

| What the page does | Why it loses a person |
| --- | --- |
| Says "30 chosen" on a machine that holds 163 | 133 skills are nowhere on the page |
| Shows 24 tiles for agents, apps and tools, 16 of them grey things that are not there | Skills begin about 1,550 px down a page of 3,133 px. The catalogue is louder than the machine |
| Mixes empty chips of skills the machine lacks among those it has | "What do I have" cannot be read without reading ticks |
| Gives a chip one press, and it takes the skill off | Nothing says what a skill is for or who sees it |
| Never says that an account does not see a skill | Each of the two other Claude accounts here misses 63 of 163 |
| Has no line on other machines | To compare four machines, a person opens four pages |
| Says "Unticking something removes it from the machine" | True only for what devbox put there |

With all 163 drawn as chips the page is 4,442 px, and 7,624 px on a phone. More chips are not the way out.

## The three, and which to build

| | A. A library | B. By where it came from | C. What this machine has |
| --- | --- | --- | --- |
| Where | A new Skills page, list and skill side by side | A new Skills page, one row per repo, machine as filter | The Users tab and the setup page |
| Best at | "What is this skill, and where is it" | "What did I take from this repo, and which machine lacks some" | "What does this machine have", for all four kinds |
| Bad at | Does not say what one machine has. Opens on a skill nobody asked for. Agents, apps and tools stay where they are | 131 of 163 fall in one group, 9 of 13 repos hold one skill. It sorts by the thing this machine knows least | No page for all machines. "Which machine has it" is answered one skill at a time |
| Height, 1440 px wide | 900 px, the list scrolls inside | 1,298 px | 1,197 px closed, 2,104 px with the skills open, 2,413 px with all four |
| Height, 390 px wide | 8,357 px | 1,551 px | 1,656 px closed, 2,732 px with the skills open |

**C, for three reasons.** It answers the question that was asked, for every kind and not only skills. It removes the grey catalogue, which is the part that feels forced. It adds no page to the sidebar.

Its weakness is comparing machines. The lines "9 skills have another text on laptop" and "On your other machines", and the dialog of one skill, cover most of that. If people still ask for it, A is part 11, over data that is already there.

## What the machine reports

### Sizes, measured

| For 163 skills | Plain | Gzipped |
| --- | --- | --- |
| A summary: a hash of the list, counts, who misses how many | 168 B | |
| Names only | 3,098 B | 1,297 B |
| **Short part:** name, 8 hex of a hash, source, who sees it | 6,293 B | 2,690 B |
| The same as plain objects | 13,992 B | 2,948 B |
| Descriptions cut at 80 letters | 16,474 B | 6,857 B |
| Descriptions cut at 300 | 36,455 B | 14,407 B |
| Descriptions whole | 43,769 B | 16,925 B |
| **Everything:** short part, date, size, whole description | 48,297 B | 19,416 B |

A description is 196 letters at the median, 482 at the 90th percentile and 846 at most. A name is 13, 30 and 50. On disk the skills are 1,487 files and 8.7 MB.

| Limit | Size | Where |
| --- | --- | --- |
| A frame: a spoke's report, and every answer to a request | 12 KiB | `packages/machine/src/wire.ts:68` |
| The user's half | 32 KiB, passed over whole when longer | `wire.ts:91` |
| A request to a machine | 4,096 B | `packages/daemon/src/spoke.ts:86` |
| A key and its value on the hub | 2 MB on the strictest page of Cloudflare's docs | Sources, below |

### Why the list cannot go in the half

- 48 KB is longer than the 32 KB the half may be, so the whole half would be passed over and the machine would lose its threads and users with it.
- Descriptions cut at 80 letters are 16 KB. T3 Code, users and agents already have 36 KB of shares in those 32 (`packages/daemon/src/report.ts:61`).
- `/api/machines` carries every half, and an open list page asks each 15 seconds (`apps/hub/lib/list-store.ts:21`). Four machines with the list in it would be 78 KB gzipped each time, about 19 MB an hour for one open tab.

### So it goes in two parts

1. **The summary goes in the half and in a spoke's report, each minute.** `rev` (a hash of the list), how many, how many without a source, how many repos, how many broken, how many each account misses, and when it was read.
2. **The list goes when the hub asks.** A new request `skills` answers in pages, cut by bytes at about 10,500, as `clean` does for storage. 163 skills are 5 pages. If `rev` changed between two pages the machine says so with a 409 and the hub starts again.
3. **The hub asks only when the summary's `rev` differs from the list it holds.** It keeps the list in a row of its own, `skills:<machine>`: one write per change. A page reads it once on opening. A machine that is off still has its list, with its date.
4. For "On your other machines" and "has another text on laptop" the page needs only the short part of the others, 2.7 KB gzipped for each.

The new row must go where the half goes, or a machine that joins under an old name shows another one's skills: `dropSent` (`packages/cli/src/hub/sample.ts:479`), which `forget` also calls.

### How it reads the folder

- **Hash:** 8 hex over the sorted paths and contents of a skill's folder. Reading everything takes 240 ms, a `stat` of everything 15 ms. The agent keeps running, so it holds the hashes in memory and reads again only what `stat` shows changed.
- **Who sees it:** by the real path a home's entry ends at. A home may be a link itself, as the default Claude home is here.
- **Two real copies** of one name, one for Claude and one for Codex, are one skill. When their texts differ, the row says so.
- **Source:** from the lock file of `npx skills`, then from devbox's own `skill-sources.json` (below).
- **Descriptions** are cut at 1,000 letters, and the list at 1,000 skills, which the line on the page then says.

### What works before a devboxd release

| Machine | Summary | The list |
| --- | --- | --- |
| devbox alone, no devboxd | Yes | Yes. It takes the same requests (`packages/daemon/src/spoke.ts:175`) |
| devboxd that lets the hub ask for anything (`workspace` in its `ops`, which the page's join command sets) | Yes. devboxd passes an unknown field of the half on | Yes. The request is forwarded as it came. Each page is written in devboxd's log and counts toward 120 a minute |
| devboxd that allows reads only | Yes | **No**, 403. It forwards `log` and `board` only (`packages/machine/src/signed.ts:169`) |
| A devbox from before this | No | No. It answers 400 or 409, and the page offers to update devbox |

Add `skills` to `WORKSPACE_READS` in part 3, so the next devboxd release closes the third row. Until then that page shows the counts and says what to update.

I read this in the code and at the tag `devboxd-v0.2.0`. I did not run it against a real devboxd. Part 3 needs a test for each row.

## Private names

Skill names can say who a client is. Three places leak them if nobody looks:

- **devboxd's log.** `loggedParams` (`packages/daemon/src/answer.ts:162`) writes every field of a request except `token`, `join` and `settings`. So a request to link or take off sends the list's `rev` and positions in it, never names. The fields `act`, `from`, `list` and `lines` exist already. 61 positions are about 240 bytes. 61 names would be about 1.3 KB and would stay in a log.
- **Addresses.** A browser keeps them. In C a skill opens as a dialog and has no address. In A the address holds a short token made of the name. The prototype does this too.
- **Searches.** Only what a person types goes to skills.sh, and the dialog says so. Tools are searched in the browser, so those words go nowhere.

Activity on the hub gives counts: "Linked 61 skills for 2 accounts on desk".

One leak is there today: `apply` and `copy` carry `owner/repo@skill` in the field `skills`, which devboxd logs. For a private repo that is a private name in the log of the person's own machine. It is small, and part 6 touches the same requests.

## The files, once the folder is the truth

| File | Today | Then |
| --- | --- | --- |
| `~/.agents/skills` and the Claude homes | Not read by the page | **What is there** |
| `.skill-lock.json` of `npx skills` | Read for removals | Where a skill came from. devbox reads it and never writes it |
| `skills.json` | What was chosen | The same: a wish. The page stops calling it what a machine has |
| `installed-skills.json` | What devbox put there and may take off | The same, and the only leave to take something off without a press on that skill |
| `skills-added` | Which refs are in, and for which agents | Goes. Folder and lock answer it |
| `skill-links.json` | | New. Links a person made by a press |
| `skill-sources.json` | | New. Repos a person named for a skill, and the hash that was checked |

### How an existing machine moves over

Nothing is written or removed on the first run with the new devbox. It reads and reports. On this machine that gives 30 skills that devbox installed, 2 that another tool installed with a known repo, and 131 without a source. All stay.

`skills-added` is read for one more release and then left alone. Two rules for the builder:

- A ref counts as there when the lock names it with that repo **and** its folder exists. If a person deleted the folder, the next `devbox up` puts it back only when it is in `skills.json`.
- `removeDroppedSkills` (`packages/cli/src/machine/setup.ts:556`) takes a whole repo off by its source, "every skill the lock says it added". That includes one that a person added from the same repo by hand. It must go by the names in `installed-skills.json`.

### `--copy`

`packages/machine/src/skills.ts:39` always copies, and no comment says why. Without it `npx skills` keeps one folder and links the rest, so an update reaches every agent. Drop it for new installs once each of devbox's agents was seen to read a linked skill. I did not test that. Skills already copied stay copies.

## Links

Today `linkSkills` (`setup.ts:722`) links into the other Claude homes only what `skills-added` names, and **unlinks any link into its own folder whose skill is not named there**. It knows its own links by comparing the text of the path (`skill-links.ts:46`).

On this machine each of the two other homes has 100 links. 30 are devbox's. The other 70 point at the same folder by another path, and are safe only because the text differs. So a press on **Link** built the simple way would be undone by the next `devbox up` or start of T3 Code.

1. Compare real paths.
2. Unlink only what devbox put there and no longer chooses, or what `skill-links.json` holds and a person took back.
3. A link made by a press goes in `skill-links.json`, so it stays.
4. Nothing is linked by itself. An account may be apart on purpose, for a client.
5. A real folder of the same name in a home is a person's. It stays, and the row says it is another copy.

An agent reads its skills when it starts, so the answer is "Every agent on desk sees all 61 from its next start".

## Taking one off

One skill, one press, one question. When devbox did not install it, the question says so, how many files go, which agents lose it and which machine still has it.

- The request carries the `rev` and the position. If the skill changed since the page read it, the machine refuses and the page reads again.
- Links to it in the other homes go with it, so none is left broken.
- `npx skills remove <name>` also deletes a folder that no lock names, so it must never be called for a skill devbox did not install, except by this press.
- I suggest that a skill without a source is moved aside for 30 days and not deleted, since nothing else may hold it. Question 3.

## A skill without a source

It works. It only cannot go to another machine by name. The page says that and gives two ways out.

**Name its repo.** The machine fetches the repo into a temporary folder and compares hashes. The same: the source goes in `skill-sources.json`. Not the same: the page says which is newer, and changes nothing until the person says which to keep. It never installs over the person's folder, and never writes another tool's lock.

**Make a repo of it.** The machine makes it with its own GitHub sign-in, private unless the person says otherwise. Files go from the machine to GitHub and never through the hub. It first looks for keys and tokens in the files, and stops if it finds one. It needs `gh` signed in on that machine, which devbox does not do today.

## Setups

- A setup compares **only skills with a source**. They have an id, `owner/repo@skill`, and a machine can fetch them.
- For the rest it says one line from the summary: "131 skills of desk stay on desk. No machine knows their repo, so a setup has nowhere to fetch them from", with **Make a repo of them**.
- The limit of 100 (`packages/machine/src/setup.ts:5`) is enough. 163 skills are 32 here, and a whole repo counts as one. The 131, made into one repo, would add 1.
- `apps/hub/lib/drift.ts:26` leaves skills out "since no file on the machine says which it has". After part 3 one does. "Has it all" then means the folder and not the wish.
- Two machines with the same source and another hash are not a trouble. One is older. The page offers the update and does not count it in Needs a look.

## Tools: mise's registry

**Measured** with mise 2026.12.20: `mise registry --json` lists 1,106 tools in 271 KB, in 15 ms. Id, description and commands alone are 94 KB, 33 KB gzipped.

**Take a copy in the hub, not a question to a machine.** A script writes the slim list into the hub, and a scheduled job can renew it. The page loads it when **Add** is first opened and searches in the browser. It works with every machine off, no typed word leaves, and there is no search that can be down. The machine's own mise has the last word: if it does not know the tool, the run says so.

- Leave out 34 tools that only a plugin can install, since a plugin runs its author's script. 1,072 stay.
- Leave out what devbox installs itself, such as `claude` and `codex`, or a person gets two of them.
- Show it under the name mise, as skills are shown under skills.sh.

### What a tool outside the 11 needs

A tool's id is checked against a fixed list nearly everywhere. About 36 files name `TOOLS` or `ToolId`, and about 20 need a change:

| Where | Change |
| --- | --- |
| `packages/machine/src/tool-list.ts`, `tools.ts` | The 11 stay as the ones with a logo and a tested version. An id is any word of `[a-z0-9][a-z0-9._-]{0,63}`. Never `npm:`, `cargo:` or a path, since those install anything |
| Flags: `config.ts`, `choose.ts`, `up.ts`, and `apply.ts`, `copy.ts` of the half | `--tools` takes any such id, and mise is asked before anything is written |
| The report | Tools on the machine that devbox did not install, from mise's own files. `mise unuse` only for those in devbox's file. The rest are a person's |
| Setups: `setup-things.ts:36`, `dotfiles-answer.ts:294`, `dotfiles-lists.ts` | They refuse with "none devbox knows". An older devbox still will |
| The page: `recipe.ts`, `drift.ts`, `marks.ts`, `copy-setup.ts`, `spec-picker.tsx` and others | A name and a letter where there is no logo |

**The trap is an older devbox.** One unknown id makes it refuse the whole list. So the machine says in its report that it takes any tool, and the hub sends such an id to no other machine.

## Things that are broken

| What | What the machine does | What the page says |
| --- | --- | --- |
| `SKILL.md` whose head cannot be read | Reports the folder's name, `broken`, no description | In the group Broken: no agent can read it |
| A folder without `SKILL.md` | The same, another kind | "This folder holds no skill" |
| A link to a folder that is gone | The same, another kind | Where it pointed, and one press to take the link off |
| A skill without a description | Not broken | "It does not say what it is for" |
| A lock file that cannot be read | Says so in the summary. Uses the refs in `skills.json` | "Where they came from cannot be read". Never "no source", which would send a person to make a repo of skills that have one |
| A lock file of a newer version | Takes `skills` from it when each entry has the shape we know. If not, as above | The same |
| A folder that may not be read | Skipped and counted | "2 folders could not be read" |

The lock is version 3 today. None of these happen on this machine: all 163 have a `SKILL.md`, and every folder is called what its skill is called. The first four rows are drawn in `data=worst`. The last three are not drawn.

## The parts, in order

Each is one pull request.

| | Part | Worth alone | Changes a machine |
| --- | --- | --- | --- |
| 1 | The half reads the folder and sends the summary. The Users tab gets one true line: "163 skills from 13 repos, 131 without a source" | The page stops saying 30 | No |
| 2 | Agents, apps and tools on the Users tab show only what is there, each on one line. The catalogue moves behind **Add** | Nothing feels forced. After `feat/nothing-by-default` | No |
| 3 | The request `skills`, the row on the hub, the list on the page with its search and filters | A person can look through all 163 | No |
| 4 | One skill: what it is for, its source, which machine and agent has it, which text is older | "Where is it" and "who sees it" have an answer | No |
| 5 | Link, for one skill or all of them, with `skill-links.json` | An account that misses 63 skills sees them after one press | Yes, by a press |
| 6 | Take one off, with the question. `removeDroppedSkills` goes by names | Skills that devbox did not install can go | Yes, by a press |
| 7 | One **Add** over other machines, agents, apps, skills.sh and the 11 tools. New machine and setups use it | One place to find things | Yes, by a press |
| 8 | Any tool in mise's registry | About 1,070 tools in place of 11 | Yes, by a press |
| 9 | Setups compare by folder, and say what stays behind | "Has it all" is true | No |
| 10 | Name its repo, then make a repo of it, as two pull requests | The 131 can move | Yes, by a press |
| 11 | Later, if people ask: the Skills page of A | One place for all machines | No |

Parts 1 and 2 can go side by side. 5, 6 and 7 need 3. 9 needs 3. Only the third row of the table on devboxd waits for a release.

For the page, the prototype holds: opening by key moves nothing, a press moves for 360 ms at most, each trouble has one button that mends it, and a machine that is off shows its last list with its date and no buttons.

## Open questions

1. A, B or C? I would build C, and A's page later if it is missed.
2. Should a new skill be linked for every account by itself, or only by a press? I drew a press, since an account may be apart for a client.
3. A skill without a source that is taken off: moved aside for 30 days, or deleted at once? I would move it aside.
4. May the hub keep the descriptions of private skills? They are 84% of the list. Without them the page shows names, and a search finds names only.
5. May devbox make a repo on GitHub from a machine's sign-in, private unless the person says otherwise?
6. May **Add** offer all of mise's registry, under mise's name? devbox tests 11 of these tools.

## What I did not do

- Nothing in the repo was changed, and its tests were not run.
- No request was sent to a real devboxd, hub or machine. The table of what works before a release is from reading the code.
- `--copy`, making a repo and comparing with a fetched repo were not tried.
- The heights are the prototype's. The real page may differ by a few px.

## Sources

- Cloudflare: [limits of Durable Objects](https://developers.cloudflare.com/durable-objects/platform/limits/), [guidance](https://developers.cloudflare.com/durable-objects/best-practices/architecture-guidance/), [pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/). The first says 8 MB for a key and its value, the second 2 MB. 48 KB is far under both. Each write of a row is billed.
- `skills` CLI 1.13.1 and mise 2026.12.20, as installed here.
