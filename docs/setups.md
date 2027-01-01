# Share a setup between your machines

Say once which machines are yours, and change what they have in one place: agents, apps, tools, skills, accounts and [files](dotfiles.md). What they share is a **setup**. A machine is in one at a time, and one machine alone can have one too.

The hub keeps the list. A machine gets a thing only after an owner pressed for it, and nothing comes off a machine from this page. What they pressed for can [wait for a machine](#what-waits-for-a-machine) that is off.

## Link your machines

1. Open **Setups**. While the hub has no setup, it opens at the machines to pick. Later **New setup** does.
2. Pick the machines that share it. The page lists what one of them has and another lacks. What all of them have is in it already.
3. Leave a row ticked to give it to all, or untick it so that it stays where it is.
4. Give the setup a name, and choose the button under the list. Each machine then gets what it lacks, and one that is off gets it when it is back.

**Share a setup with it**, in the **More actions** menu of a machine, opens the same question for that one. An old link such as `#/copy?from=desk-1&to=box-2` leads there too.

A setup is made of what devbox was told to install there, of the skills in the machine's skills folder that have a source, and of the Claude Code and Codex accounts in T3 Code, each with its id, name and color. It leaves out:

- Every skill without a source. One line on the page counts them. They stay on that machine, since no machine knows where to fetch them from.

- Every login, accounts of other agents, and accounts that are turned off.
- What you installed yourself.
- T3 Code's other settings and its MCP servers, and your repositories.
- The system. [t3os](machine.md#a-machine-with-t3os) has an installer of its own, which erases the whole disk.

## Change it in one place

- **Add** puts a skill, an agent, an app, a tool or an account in the setup. It starts with what your machines have and the setup lacks, and **Make a new account** is under the list. It says which machines get it now, which get it when they are back and until which day, and which repo a skill comes from. A machine whose devbox is too old for a [tool mise knows](agents.md#tools) is named there, and gets the tool once you update devbox on it. Choose one machine first to try it there. The others lack it until you press **Update**. When that machine goes offline before you add it, the page waits for you to choose again.
- **Found on a machine** lists what a machine has that the setup does not hold. **Add to all** shares it, and **Only here** leaves it to that machine. A machine says of itself what it has, so nothing of it is shared by itself.
- **The menu of a row** says where the thing is. It gives it to the machines that lack it, leaves it out on one, or puts it back.
- **Files** has the [dotfiles](dotfiles.md) of the setup, and **Changes** says who changed what.

A press does what the page said, and no more. Only the machines it named get something, and T3 Code restarts only where it said so. When the page learns meanwhile that something changed, less goes out and never more: nothing for a machine that left the setup, and nothing that somebody took out. A machine that joined waits for its own **Update**. When you press for a machine that is off or still gets something else, what you pressed for [waits for it](#what-waits-for-a-machine).

An account goes only to a machine that has T3 Code, or gets it from the setup. On any other one, the row says that there is no T3 Code.

## What the line of a machine says

Each machine has one line and at most one button.

| Line | What to do |
| --- | --- |
| Has it all | Nothing. Its skills folder holds every skill of the setup |
| Has it all. 2 skills have another text | Nothing has to be done. [Its list of skills](manage-machines.md#change-what-a-machine-has) shows which |
| 3 things behind | **Update** gives it what it lacks |
| 3 things wait | Nothing. The hub gives them by itself. **See** lists them |
| 3 things on the way | Nothing. The machine gets them now |
| The machine's own reason. The hub tries once more | Nothing yet. Put that right if you can. The hub tries one more time |
| Waits for a yes to restart T3 Code | What is left would end the agent sessions open there. **Go on** asks before it does |
| Lacks 2 skills of acme-tools/kit that others have | That repo is in the setup as a whole, and another machine has more of it. See [below](#how-the-page-tells-which-skills-a-machine-has) |
| Has another review | A skill named `review` is there from another repo, or without a source. An update would write over it, so it sends none. **Leave it out**, in the menu of the row, settles it, or take that skill off the machine first |
| The update ended, and review did not come by it | The machine could not get it. The log of that update says why: the repo is private or gone, the repo holds that skill no more, or [something else has its name](agents.md#skills). Put that right, and press **Try again** |
| 2 accounts to sign in | **Sign in** goes through them, one after the other |
| Has another Work | That account is not the one the other machines have. **See** gives the command that signs it out |
| Has not said all of what it has | T3 Code there has not named its accounts. It does so once it runs |
| The hub is reading its skills | Wait a minute. The hub asks for the list when the skills changed |
| Its devbox is too old to say its skills | **Update devbox** there |
| Its devboxd does not let the hub read its skills | [Allow `workspace`](daemon.md#root-ops-a-hub-can-ask-for) in `--ops` there. devboxd 0.2.0 and older ask for that before the hub may read the list, and a newer one does not |
| Offline | Turn it on. The page then says what it lacks. Until then the line says how many things wait for it, or what the last list of its skills lacks and how old that list is. **Give it what it lacks**, in its menu, has the hub give it all when it is back |
| Takes nothing from this hub | **See how** gives the command that lets the hub in |
| Needs a newer devbox | Update devbox there |
| Waits to restart T3 Code | Agent sessions are open there. **Go on** asks before it ends them |

### How the page tells which skills a machine has

The page goes by the skills folder and not by what was chosen. A skill you put there with `npx skills` counts like one that devbox added, and one that you deleted counts as missing. The machine goes by the same folder, so an update brings back what you deleted.

- **One skill**, such as `acme-tools/kit@review`, is there when the folder has a skill of that name from that repo.
- **A whole repo**, such as `acme-tools/kit`, is there when the folder has a skill from it. Nobody asks GitHub what the repo holds today, so a skill that is new there shows on no machine. When one of your machines has more skills of the repo than another, the line of the other one says how many it lacks. **Update** does not bring those: of a repo that was added before, the machine puts back what is missing and does not ask what is new. To get them, take the repo out in **Users** on the machine's page, and add it again.
- **Another text** under one name is no trouble. The hub knows that two texts differ, and not which one is newer. With three machines or more, the one that differs is named. With two, both are.
- **Not known** is never "Has it all". The line says why: the hub reads the list just now or could not, the devbox there is too old, some folders cannot be read, or the machine cannot say where its skills are from.

An update runs on the machine and the hub sends it, so you can close the page after the press. One of very many accounts or skills goes in parts, and the hub sends each once the one before it is there. When an update stops halfway, what it added stays and the hub goes on with the rest. When two tries in a row add nothing, the line says why, and **Try again** goes on with the rest.

- An update only adds. What the machine has stays, and it changes no account there.
- Installing an agent or Board restarts T3 Code, which ends the agent sessions open there. The page says so before you start. For any other restart, the machine stops while sessions are open and asks first.
- Each account it adds signs in to a folder of its own, `~/.agent-accounts/<id>`. The page only names an account. The machine makes the folder.
- It runs `devbox up`. Something you dropped there earlier that devbox could not remove yet [comes off then](machine.md#what-stays-when-you-run-it-again), as in any run. For a skill, that is only [as far as it is devbox's](agents.md#drop-a-skill).

## What waits for a machine

Press once, and close the page. A machine that is on gets it at once. For one that is off, or that still does something else, the hub keeps what you pressed for and gives it when the machine is back or done. It tries for 14 days, and the page names the last day before you press.

**See**, on the line of the machine or in its menu, lists each press that waits: what it brings, who pressed, when, and until when. **Cancel** takes one back. Members and viewers see the list without **Cancel**. What is on its way already may still arrive after a **Cancel**.

Before each try the hub looks again. It gives nothing when the 14 days are over, when whoever pressed is no owner any more, when the machine left the setup or takes nothing from this hub, and when somebody took the thing out, left it out there, or the machine has it by now.

What waited never restarts T3 Code and takes nothing off. When only things are left that would restart it, the line says **Waits for a yes to restart T3 Code**. When the machine refused twice, the row says why in the machine's words, and which button to press.

Up to 20 presses wait for one machine. To make room, take one back.

## Sign in to every account

No login goes from one machine to another. **Sign in** on a machine's line opens every sign-in that waits, by account and then by machine, so your browser is signed in once for all of them. When one is done, the next one starts. **Skip** leaves one for later.

The hub can tell whether two machines have [the same account](manage-machines.md#which-accounts-are-the-same) for Claude Code alone. How a sign-in goes, and what you trust the hub with, is under [Sign in to an agent account](manage-machines.md#sign-in-to-an-agent-account).

## Leave, or stop

- **Take out of** a setup, in the menu of a machine, leaves everything on it. It no longer follows the setup.
- **Stop sharing**, in the menu of the setup, ends it for all. Each machine keeps what it has, and the files keep their versions.
- A machine you [remove from the hub](manage-machines.md) leaves its setup too.
- A machine that joins the hub again under a new name stays in its setup, with what was left out there. **Changes** has the old name and the new one.

A setup holds 64 accounts and 100 skills, and 50 machines share one. The hub has a request for each of these, under [Ask for a setup](hub.md#ask-for-a-setup).
