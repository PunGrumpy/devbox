# Agents, tools and skills

`devbox up` installs the agent CLIs, the languages and the skills you choose, and removes the ones you drop. This page lists each choice and says how devbox tells what a machine has.

## Agent CLIs

T3 Code finds an agent by its binary name on `PATH`, so a fresh machine needs the CLIs installed. `devbox up` installs the ones you choose. The first time it runs on a terminal it asks, and it saves the answer in `<data>/.config/devbox/agents.json`. Later runs read that file and ask nothing. Without a terminal and without that file (Upstash, instabox, a systemd start) it installs the defaults, Claude Code and Codex, and saves nothing, so the next run on a terminal still asks.

| Agent | `--agents` id | Installed with | Kept current by | Log in once with |
| --- | --- | --- | --- | --- |
| Claude Code | `claude` | `claude.ai/install.sh`, into `<data>/.local/bin` | itself | `claude auth login` |
| Codex | `codex` | npm, `@openai/codex`, into `<data>/.local` | `devbox serve` at each start | `codex login --device-auth` |
| Devin | `devin` | `cli.devin.ai/install.sh`, into `<data>/.local/bin` | `devin update` on a terminal | `devin configure` |
| OpenCode | `opencode` | npm, `opencode-ai`, into `<data>/.local` | `devbox serve` at each start | `opencode auth login` |
| Antigravity CLI | `agy` | `antigravity.google/cli/install.sh`, into `<data>/.local/bin` | itself | `agy`, then sign in on its welcome screen |
| Grok Build | `grok` | `x.ai/cli/install.sh`, into `<data>/.grok/bin`, linked into `<data>/.local/bin` | itself | `grok login --device-auth` |

```sh
devbox up --agents claude,codex,devin   # set the list; it is saved
devbox up --agents pick                 # ask again, with the saved list ticked
devbox up --agents none                 # manage no agent CLI
```

`--agents` replaces the saved list, so add or drop one by naming the new list. The next `devbox up` removes a dropped agent's CLI: `npm rm -g` for one from npm, and the launcher in `<data>/.local/bin` for one from an install script. Its settings and its login stay, and so does a copy that devbox did not install, on PATH or in `<data>/.local/bin`. A removal that fails prints a failed check, and the next run tries again. Logging in stays yours: after installing an agent, `devbox up` prints the command. An install that fails prints a failed check and does not fail `up`, and the next run tries again. Installing an agent restarts T3 Code, so it sees the new binary. Installing does not turn on the agent's provider in T3 Code: if T3 lists it as off, turn it on in its settings.

The file lives in `--data`, not `~/.config`, because on Upstash only `/workspace` survives a rebuild. Run `devbox up` with the same `--data` the box uses.

## Tools

```sh
devbox up --tools node,python,uv   # set the list; it is saved
devbox up --tools pick             # ask, with the saved list ticked
devbox up --tools none             # no language, only Starship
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

The setup that runs after T3 starts installs the chosen tools with mise, beside Starship, which the shell's prompt needs, and `gh` when the machine has none. devbox writes only to mise's global `config.toml`, with `mise use --path` one tool at a time, so a tool mise cannot install leaves the others installed. A tool a file in mise's `conf.d` declares is yours: devbox neither declares it again nor removes it, counts it as installed, and says so in one line. It asks only with `--tools pick`. With nothing saved and no flag it installs Go and Rust and saves nothing, which is what every machine got before `--tools`.

A tool counts as installed when `config.toml` names it and mise holds a version of it under `<data>/.local/share/mise/installs`, or when a file in `conf.d` names it, so one that only a project's `.mise.toml` installed does not count. When a chosen tool is not, and T3 keeps running, `devbox up` installs it then rather than at T3's next start, unless `--no-setup` is set, or another process is still [setting the machine up](manage-machines.md#when-a-machine-does-not-have-what-it-chose) and installs it. A tool mise fails to install prints a warning, and the next run tries again.

The next `devbox up` removes a dropped tool with `mise unuse --path <config.toml> <tool>`, which also deletes the version no other mise config uses. A dropped tool `conf.d` declares stays. Node.js stays while devbox's own npm is mise's, or while Board or agent-browser is chosen, and `up` says so. With `--no-setup` no tool is removed.

## Skills

```sh
devbox up --skills mattpocock/skills@grilling,vercel/turborepo   # set the list; it is saved
devbox up --skills pick    # ask, with the saved list ticked
devbox up --skills none    # no skill
```

A skill is a folder on GitHub of instructions that an agent reads and follows, with the access the agent has. Name one as `owner/repo@skill`, or every skill in a repo as `owner/repo`. `npx skills find <word>` searches for them. A whole repo takes in its skills named one at a time, a name given twice counts once, and the list keeps the order you gave. Owners, repos and skills are held to the characters GitHub and the skills CLI allow, so no shell word gets through.

Before it took repos, `--skills` took the ids below. Each still works and stands for the skills listed, each as `<repo>@<skill>`. The hub page names skills as refs only.

| Entry | Id | Repo | Skills it stands for |
| --- | --- | --- | --- |
| Grilling | `grilling` | `mattpocock/skills` | `grilling` |
| Writing Guidelines | `writing-guidelines` | `vercel-labs/agent-skills` | `writing-guidelines` |
| Improve | `improve` | `shadcn/improve` | `improve` |
| Turborepo | `turborepo` | `vercel/turborepo` | `turborepo` |
| React Doctor | `react-doctor` | `millionco/react-doctor` | `react-doctor`, `improve-react`, `improve-threejs`, `performance`, `deslop` |
| tstack | `tstack` | `t3dotgg/tstack` | `babysit-pr`, `catch-up`, `council`, `file-pr`, `full-send`, `full-stop`, `leaving-pr-comments`, `modernize`, `sol-loop`, `takeover` |
| UI Recording Timeline | `rauchg` | `rauchg/skills` | `ui-recording-timeline` |
| Emil Kowalski | `emil` | `emilkowalski/skills` | `emil-design-eng`, `review-animations` |
| Stageshow | `benjitaylor` | `benjitaylor/skills` | `stageshow` |
| Craft | `craft` | `gustavo-fior/craft` | `craft-design-engineering` |
| PunGrumpy | `pungrumpy` | `PunGrumpy/agents` | `cli-builder`, `dx-design`, `rust-best-practices`, `style-transfer`, `system-design`, `testing-patterns` |

The setup that runs after T3 starts adds the chosen skills for the chosen agents that take skills, with one `npx skills add https://github.com/<owner>/<repo>.git --skill <skills> --global --yes --copy --agent <agents>` per repo, and no `--skill` for a whole repo. A repo that fails leaves the others added. It asks only with `--skills pick`, which offers every skill this machine chose before, kept or dropped. With none it says how to name one. With nothing saved and no flag it adds no skill and saves nothing.

devbox saves the list in `<data>/.config/devbox/skills.json`, and the skills dropped since under `dropped`, so `pick` offers them again. A list an older devbox saved as ids reads as the skills they stand for, and the next save writes those. A machine an older devbox gave the whole list keeps every entry: the first `devbox up` saves them all and says so in one line, and the first one without `--no-setup` deletes the old `<data>/.devbox-skills`.

devbox notes what it added, and for which agents, in `<data>/.config/devbox/skills-added`, so a later start adds only a new skill, or every one again for a new agent. When a skill is new and T3 keeps running, `devbox up` adds it then rather than at T3's next start, unless `--no-setup` is set. A repo that fails to add prints a warning, and the next start tries again.

The next `devbox up` takes a dropped skill off with `npx skills remove <skill> --global --yes`, and a dropped whole repo with `npx skills remove <owner>/<repo> --global --yes`. When a whole repo narrows to some of its skills, it takes the repo off and adds those back. A removal that fails prints a failed check, and the next run tries again.

`npx skills` writes Claude Code's copies into `$CLAUDE_CONFIG_DIR/skills` alone, and each Claude home reads only its own, so devbox links every skill it added into the `skills` of each other Claude home, the same homes that get `CLAUDE.md`. A link points at the one copy, so updating a skill updates every home. A skill directory in a home that is not a link devbox made is yours: it stays, with one line that says so. A skill devbox drops loses its link in every home. With `--no-setup` nothing is added, linked or removed. `PunGrumpy/agents` is a private repo, so it needs a gh login on the machine.
