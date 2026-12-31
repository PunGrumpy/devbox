# Agents, tools and skills

`devbox up` installs the agent CLIs, the languages and the skills you choose. Each list works the same way:

- A flag such as `--agents claude,codex` names the whole list. When it leaves out what the machine has, `devbox up` [asks first](machine.md#what-stays-when-you-run-it-again). `--remove codex` takes one off and keeps the rest.
- `pick` asks, with the saved list ticked. `none` installs none.
- Without the flag, a run keeps the saved list and asks nothing. A machine nobody chose anything for gets nothing.
- devbox removes only what it installed. What you installed yourself stays, except an app on [a machine from an older devbox](apps.md).
- An install or a removal that fails prints a line and does not fail `devbox up`. The next run tries again.

You can also change them [from the hub](manage-machines.md#change-what-a-machine-has), or [share them between machines](setups.md).

## Agent CLIs

| Agent | `--agents` id | Installed with | Kept current by | Log in once with |
| --- | --- | --- | --- | --- |
| Claude Code | `claude` | `claude.ai/install.sh`, into `<data>/.local/bin` | itself | `claude auth login` |
| Codex | `codex` | npm, `@openai/codex`, into `<data>/.local` | `devbox serve` at each start | `codex login --device-auth` |
| Devin | `devin` | `cli.devin.ai/install.sh`, into `<data>/.local/bin` | `devin update` on a terminal | `devin configure` |
| OpenCode | `opencode` | npm, `opencode-ai`, into `<data>/.local` | `devbox serve` at each start | `opencode auth login` |
| Antigravity CLI | `agy` | `antigravity.google/cli/install.sh`, into `<data>/.local/bin` | itself | `agy`, then sign in on its welcome screen |
| Grok Build | `grok` | `x.ai/cli/install.sh`, into `<data>/.grok/bin`, linked into `<data>/.local/bin` | itself | `grok login --device-auth` |

```sh
devbox up --agents claude,codex,devin
```

The first `devbox up` on a terminal asks which you want, with none ticked. Without a terminal it installs none, and says how to add some. T3 Code and the other [apps](apps.md) bring no agent of their own, so `devbox up` says so when an app that needs one has none.

Sign in to each yourself, with the command in the table. A dropped agent keeps its settings and its login. If T3 Code lists an agent as off, turn it on in T3 Code's settings.

An account that [a setup](setups.md) brought signs in to a folder of its own, so its command names that folder. The hub's page [signs it in with a link](manage-machines.md#sign-in-to-an-agent-account), and shows the command too:

```sh
CLAUDE_CONFIG_DIR=~/.agent-accounts/claudeAgent_2 claude auth login
CODEX_HOME=~/.agent-accounts/codex_1 codex login --device-auth
```

> [!NOTE]
> Installing an agent restarts T3 Code, which ends its agent sessions, so do it when no agent is working.

## See every agent

The hub's **Factory** page shows every coding agent on your machines, in whatever app it runs. devbox looks once a minute, and you set up nothing in the agent or the app.

- **Needs you** has one agent at a time that waits for you or has failed. A button opens its thread in T3 Code. An agent in another app has no link, so the card says where to find it. `J` and `K` go to the next one and the one before it.
- **Floor** draws your agents at work, each on its machine. Tasks on a [Board](apps.md#board), pull requests and merged work have a place of their own beside them. Press one to [see it from near](#look-around-the-floor). `F` hides the floor, and the browser remembers that.
- **Look**, in the bar over the page, changes how that is drawn. The small pictures beside it go straight to another world. You start at **Headquarters**, the top floor of your own company, where each machine has a corner with its name. **Night market** is a street where each is a stall. **Factory line** is a hall with one belt through it, where each is a cell and merged work leaves by train. **Thai restaurant** is an old shophouse where each is a stove and merged work leaves on a motorbike. **Launch site** is a coast with a rocket, where each is a bay and merged work goes up. Then [make it yours](#make-the-factory-yours).
- **Work** has a row for each agent and each task, with the app it is in and where, such as the herdr workspace. A place on the floor shows only its own.
- **Accounts** has what is left of the limits of each account. One that several machines are signed in to shows once, with the machines it is on. The hub knows it is one when Claude Code says so on each of them, or when the agent, the name and the plan are the same and the limits start over at the same time.

| Where it runs | What devbox asks | What the row has |
| --- | --- | --- |
| T3 Code | T3 Code's own database | Title, project, status, pull request and a link |
| [Rex](apps.md#rex-server) | Rex's server | The name of the Rex session, and the status |
| herdr | herdr's socket | The name of the workspace, and the status |
| Orca | `orca-ide worktree ps`, while an agent runs in Orca | The name of the worktree, and the status |
| tmux | `tmux list-panes`, of your default tmux server | The name of the tmux session |
| Zellij, GNU Screen, Cursor, VS Code, Zed or a terminal | The processes that run | The app's name |

Claude Code says its own title and status wherever it runs. Codex does while its background server runs. For Devin, OpenCode, Antigravity CLI and Grok Build, the status is known only in an app that says it, and is **Status unknown** anywhere else. devbox never guesses one.

- devbox sees only the agents of the user it runs as. Those of root or of another person on the machine are not on the page.
- An agent that another agent started is not a row of its own.
- devbox only reads. It starts no agent, changes no settings, adds no hook, and opens no login.
- On [a Mac](machine.md#what-a-mac-does-not-have) an agent that says nothing for itself has no project.

[What of it leaves the machine](manage-machines.md#vitals-updates-and-pairing) says which names and titles the hub gets. A machine with an older devbox shows T3 Code and Rex alone, until you [update it](machine.md#update-a-machine).

### Look around the floor

Press a machine, the Board, **Pull request** or **Merged** on the floor, or its name. The floor goes there, and the list has what is there and nothing else. The path over the page names it. The bar says how much is there and who needs you, with the way back and the place before and after it. The address is of that place, so you can send it to somebody. `Esc` goes back.

The tools at the foot of the floor each have a key:

| Key | What it does |
| --- | --- |
| `L` | Hides the names on the floor, and shows them again |
| `P` | Pauses all that moves by itself |
| `W` | Fills the screen with the floor, for a screen on a wall. An iPhone cannot do that, so it has no such button |
| `T` | Goes from place to place and says what is there, until you press anything |

The browser remembers the names and the pause.

### Make the Factory yours

Press **Look** in the bar. The world stays in view and shows a choice while your mouse is on it. Another kind of world shows once you pick it.

- **Light** follows the page or the clock, or is always day or night.
- **Sign** is your own words on the large sign, up to 24 characters.
- **Who is who** says which character each kind of agent is. The mark of its app stays on it.
- **Machines** has the colour of each corner, stall, cell, stove or bay.
- **Pet** and **Pace** say who else is there and how much moves by itself. Nothing does on a device that asks for less motion.

Press an agent or a machine in the world to go to what you can change on it. Each change is kept at once. **Reset** goes back to the look you started from, and **Undo** takes back a change, a reset too.

Every look shows the same work, and red and pink always mean that an agent needs you or failed. Yours is kept in this browser, and nobody else sees it.

The floor is a small 3D world, and the list has all that it shows. **Hide floor** leaves the world out, so a slow computer has none of it to load. In a browser that cannot draw it, the list has the whole width and a line over it says so.

## Tools

```sh
devbox up --tools node,python,uv
```

| Tool      | `--tools` id | What mise installs |
| --------- | ------------ | ------------------ |
| Node.js   | `node`       | `node@lts`         |
| Python    | `python`     | `python@latest`    |
| uv        | `uv`         | `uv@latest`        |
| Go        | `go`         | `go@latest`        |
| Rust      | `rust`       | `rust@latest`      |
| Deno      | `deno`       | `deno@latest`      |
| pnpm      | `pnpm`       | `pnpm@latest`      |
| Java      | `java`       | `java@latest`      |
| Zig       | `zig`        | `zig@latest`       |
| Terraform | `terraform`  | `terraform@latest` |
| kubectl   | `kubectl`    | `kubectl@latest`   |

`--tools` takes any other tool too, by the name [mise's registry](https://mise.jdx.dev/registry.html) has for it, and installs its newest version:

```sh
devbox up --tools node,ripgrep,jq
```

Before `devbox up` changes anything, it asks the mise on the machine for each new name. It stops and says why when:

- mise does not know the name.
- mise has another name for the tool, such as `aws-cli` for `awscli`. The run says which.
- mise installs the tool only with a plugin, which is a script that need not come from the maker of the tool. devbox runs none. A tool that mise can also install another way, such as `neovim`, comes that way.
- The word is more than a name, such as `npm:cowsay`, `ripgrep@14` or a path.
- devbox installs it another way, such as `claude` with `--agents`.

The names outside the table make a list of 1,024 characters at most.

> [!WARNING]
> A tool runs as you. mise gets it from where its makers publish it, and what mise checks of the download [depends on the tool](https://mise.jdx.dev/security.html).

[mise](https://mise.jdx.dev) installs them once T3 Code runs, with [Starship](machine.md#shell), and `gh` when the machine has none.

devbox writes only to mise's global `config.toml`. A tool that a file in mise's `conf.d` names is yours: devbox neither installs nor removes it. Node.js stays while Board, agent-browser or devbox's own npm runs on it, and `devbox up` says so.

## Skills

```sh
devbox up --skills mattpocock/skills@grilling,vercel/turborepo
```

A skill is a folder on GitHub of instructions that an agent reads and follows. Name one as `owner/repo@skill`, or every skill in a repo as `owner/repo`. `npx skills find <word>` searches for them.

> [!WARNING]
> An agent follows a skill with all the access the agent has. Add only skills you have read or whose authors you trust.

devbox installs them for every chosen agent that takes skills, and in every Claude home on the machine. A folder of your own in a home stays. A private repo needs a `gh` login on the machine.

Each run of `devbox up` looks in the skills folders, `~/.claude/skills` and `~/.agents/skills`, and adds what is missing. A skill you deleted by hand comes back, so take it out of `--skills`, or [take it off on the hub](manage-machines.md#change-what-a-machine-has), when you want it gone.

devbox adds a skill only where its name is free. What you wrote yourself, or added from another repo, stays as it is, and the run says which skill it left out and what has its name. Of a whole repo the rest goes on. Once you rename or delete yours, the next run adds the one it left out. A machine whose `~/.agents/.skill-lock.json` is gone cannot say where its skills are from, and devbox then counts those that it wrote down it added. When that file is there and cannot be read, `npx skills` adds nothing until you fix or delete it.

These ids still work in `--skills`, each for the skills it stands for:

| Id | Repo | Skills it stands for |
| --- | --- | --- |
| `grilling` | `mattpocock/skills` | `grilling` |
| `writing-guidelines` | `vercel-labs/agent-skills` | `writing-guidelines` |
| `improve` | `shadcn/improve` | `improve` |
| `turborepo` | `vercel/turborepo` | `turborepo` |
| `react-doctor` | `millionco/react-doctor` | `react-doctor`, `improve-react`, `improve-threejs`, `performance`, `deslop` |
| `tstack` | `t3dotgg/tstack` | `babysit-pr`, `catch-up`, `council`, `file-pr`, `full-send`, `full-stop`, `leaving-pr-comments`, `modernize`, `sol-loop`, `takeover` |
| `rauchg` | `rauchg/skills` | `ui-recording-timeline` |
| `emil` | `emilkowalski/skills` | `emil-design-eng`, `review-animations` |
| `benjitaylor` | `benjitaylor/skills` | `stageshow` |
| `craft` | `gustavo-fior/craft` | `craft-design-engineering` |
| `pungrumpy` | `PunGrumpy/agents` | `cli-builder`, `dx-design`, `rust-best-practices`, `style-transfer`, `system-design`, `testing-patterns` |

### Drop a skill

`devbox up` looks at a skill you dropped right before it takes it off, in `~/.claude/skills` and `~/.agents/skills`:

| What stands there | What happens |
| --- | --- |
| The text that was added | It is deleted |
| Another text, since you changed it or put your own in its place | It moves to `~/.config/devbox/skills-aside`, and the hub can [put it back](manage-machines.md#change-what-a-machine-has) for 30 days. Then the machine deletes it for good |
| A text nobody can compare, since `~/.agents/.skill-lock.json` has no hash of what was added, or the skill has a `metadata.json` in its repo, which `npx skills` counts in the hash and does not copy | The same |
| A skill from another repo or a folder, a link to a skill you keep elsewhere, or one that nothing says devbox added | It stays, the run says so, and devbox does not try again |

The hash is the one `npx skills` writes when it adds a skill, so this holds for skills added by an older devbox too. A Git folder inside a skill counts as a change. What Python and npm make there does not.

A whole repo you drop goes by the same rule, skill by skill. When you keep one skill of it, that one stays as it is. When the lock file cannot be read, nothing comes off until you fix or delete it.

## Where the choices are saved

`agents.json`, `apps.json`, `tools.json` and `skills.json` are in `<data>/.config/devbox`, where `<data>` is `--data`, `$HOME` by default. Run `devbox up` with the same `--data` each time.
