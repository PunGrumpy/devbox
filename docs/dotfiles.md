# Keep your dotfiles on the hub

Write your shell, your prompt, your Git settings and your rules for agents once, keep them on your hub, and put them on any machine with one line. The machine shows what changes, asks, and keeps the old files.

A **setup** is files with versions, and lists without: the agents, apps, tools, skills and accounts that go with the files. This page is about the files, and each save makes a new version of them. [Share a setup between your machines](setups.md) is about the lists. The hub also has a setup named `devbox`, which holds [the shell devbox gives a machine](machine.md#shell). Nobody changes that one, so copy it to start your own.

## Make your own

An owner opens **Setups** on the hub's page, then **Files** in a setup, and starts in one of three ways: **Make it yours** copies what every machine starts with, **Drop files here** takes the ones you have, and **From nothing** is empty. Nothing is on the hub until you choose **Save**.

- **The picture** shows your prompt and your short commands as a terminal does. The page draws it from the text of your files and runs none of it. A part it cannot draw is a dashed box with the part's name.
- **The controls** beside it change parts, colours and symbols, and **Short commands** takes an alias. Each changes its own line in the file and leaves the rest as you wrote it, comments too.
- **Files** opens each one as text. A line that no setup may hold, or that looks like a secret, is named while you type.
- **The lists** stay as they are through a save, and going back to an older version leaves them too. The other tabs of the setup [change them](setups.md#change-it-in-one-place).

What you did not save stays in that tab through a reload, a save that failed or a sign-in that ran out. A file with a line that may be a secret stays in the page's memory alone, so the browser asks before you leave.

Each save is a new version and changes no machine. When somebody saved since you started, the page shows what they changed. You can put yours on top, and choose between the two for each file you both changed. **Versions** shows what each one changed, line by line. Going back to one saves it again as the newest.

## Put them on a machine

Choose **Use on a machine**, then **Make the line**, and paste the line at a terminal on the machine, as yourself. The page counts down its 10 minutes and says when a machine took it:

```sh
DEVBOX_DOTFILES=<code> devbox dotfiles use https://hub.example.com
```

It gets the version, changes nothing yet, and says what each file would do:

```
Everyday, version 12
  File
  ~/.config/starship.toml  changes, +1 −1
  ~/.gitconfig             new, +8 −0
  ~/.tmux.conf             is your own, and stays unless you say so, +1 −1
  ~/.zshrc                 is your own. The set's goes first, and your 2 lines stay below and win
  Adds Go and studio-kit/skills@review-ui
? Put Everyday, version 12 on this machine? (y/N, d shows the lines)
```

- **`d`** shows the lines that change, and asks again. Enter is no.
- **A file of your own** stays unless you tick it in the list that comes next.
- **Agents, skills and tools** are added to the machine's own [lists](agents.md) once the files are in place, by `devbox up`. It gets the lists as they are at that moment, with what is kept for this machine alone and without what is kept off it. The next `use` takes off what is no longer in them, but never something you had before. A change of the lists alone makes no version, so no machine is behind for it.
- **A hub over plain `http`** is taken only on this machine or your tailnet. One that listens on `127.0.0.1` reaches no other machine, and the page says so.

There is no flag that says yes for you, and it stops where there is no terminal. The code works once. It goes in the environment, so no other user of the machine reads it from the list of processes.

`devbox dotfiles` says which version the machine has and which files differ from it.

## Where each file goes

| File | What happens |
| --- | --- |
| `.zshenv`, `.zprofile`, `.zshrc`, `.zlogin`, `.bashrc`, `.bash_profile`, `.profile`, `.gitconfig`, `.config/git/config` | The machine keeps a file of its own, whose first two lines load the setup's. **Lines below them are the machine's own, and win.** So what you or an installer add there stays |
| `AGENTS.md` | Goes to `<data>/.config/devbox/AGENTS.md`, [the rules every agent reads](machine.md#your-own-agent-rules) |
| Every other | Written to its place under home, for you alone to read. One marked to run can be run |

A link you made is left alone, and so is what it leads to. devbox's own link to its shell gives way to the setup's file. A file you change here later stays as you left it, and `devbox dotfiles` says that it differs.

With [`--data`](machine.md), the version and your old files are kept there. When home is made anew in a rebuild, `devbox serve` puts the files back without asking, since you said yes to it on this machine. It never writes over a file that is there.

## Go back

```sh
devbox dotfiles back
```

It shows each file and asks, then puts back what stood there before the last `use`. Run it again for the use before that. devbox keeps the old files of the last 5 uses, in `<data>/.config/devbox/dotfiles/before`. What the setup installed stays, and `back` gives the command that takes it off.

devbox takes out its two lines only where they stand first in the file. Where a line of yours came above them, or you moved the file and left a link, `back` changes nothing and names the line to take out, since every shell would otherwise miss the file it loads. The same goes for a version that no longer has that file.

When the machine stops halfway through a change, the next `devbox serve` or `devbox dotfiles` finishes it.

## What no setup may hold

The hub refuses these, and the machine refuses them again by itself:

- **A path out of home**, or one where SSH keys, sign-ins, devbox's own files, programs that start by themselves or the environment of every program are, such as `.ssh`, `.claude`, `.aws`, `.azure`, `.netrc`, `.npmrc`, `.config/gh`, `.config/gcloud`, `.config/devbox`, `.config/systemd` and `Library/LaunchAgents`.
- **A key**, such as a private key or a token of GitHub, AWS, Slack or an agent's provider. The refusal names the file and the line, and never repeats it.
- **More** than 256 KB in a file, 1 MB or 200 files in a setup, 100 skills, 20 setups on a hub, or 64 MB for all of them.

A plain value beside a word such as `password` or `token` is asked about. Say that it is no secret, or take it out. **No check finds every secret:** a long random word with no name beside it passes. Keep a secret on the machine, in a line of your own in `~/.zshrc`.

## What the hub keeps

The newest 50 versions of the files of each setup, and any older one a machine still has. A file that did not change is kept once. On Cloudflare the hub seals each file with [`HUB_STORE_KEY`](cloudflare.md#run-the-hub-on-cloudflare-workers), and keeps none until that is set. A hub on a machine keeps them in `~/.local/state/devbox/hub.sqlite`, which only you can read.

The lists are not in a version. The hub keeps them as they are now, with who put each thing in and when, the newest 200 changes, and the hash of what each machine was given. They are no secret, so a hub on Cloudflare keeps them without `HUB_STORE_KEY`. A hub that kept lists in its versions takes those of the newest one out once, when it first reads its setups.

Everybody who may [use the hub](hub.md#let-other-people-in) sees the names of the setups, their versions and which machine has which. Only an owner reads a file, saves, removes and makes a code. [The record](hub.md#see-who-asked-for-what) names the setup and the version of each save and each code, and the machine that took it. It never holds a line of a file.

A machine reports the version it has, the names of the files that differ, and how many lines of its own are below the setup's. It never sends a line.

> [!WARNING]
> The files of a setup are code that runs as you in every shell. Whoever controls the hub, or an owner's sign-in to it, chooses what your next `use` brings. So look through what `d` shows before you say yes. The hub has no request that puts files on a machine: that takes your yes at the machine's own terminal.

## Ask for them yourself

These need a sign-in to the page, but for the last.

| Request | Who | What it does |
| --- | --- | --- |
| `GET /api/dotfiles` | Everybody | Lists the setups with their versions, the newest first, and the machines that have one. A machine's `hash` is that of its version, and its `given` that of what it got, lists and all. `canSave` is `false` while the hub has no `HUB_STORE_KEY` |
| `GET /api/dotfiles/<id>/<n>` | An owner | A version, with what each file says, and the lists as they are now |
| `POST /api/dotfiles` | An owner | Makes a setup from the body below. Answers 201 with its `id` and `version` |
| `PUT /api/dotfiles/<id>` | An owner | Saves a new version. `from` is the version you started from: when somebody saved since, it answers 409 with the `newest` and saves nothing. It is 0 for the first files of a [setup](hub.md#ask-for-a-setup) that has none. `name` is optional and renames the setup |
| `DELETE /api/dotfiles/<id>` | An owner | Removes the files and their codes. A machine that has them keeps its own. The lists stay while machines share the setup, and go with the files when none does |
| `POST /api/dotfiles/<id>/<n>/code` | An owner | Makes a one-time code for a version |
| `POST /api/dotfiles/take` with `{"code": "<code>"}` | Whoever has the code | Gives the version, once |

```json
{
  "name": "Everyday",
  "what": "New short command gs",
  "files": [
    { "path": ".zshrc", "runs": false, "text": "alias gs='git status -sb'\n" },
    {
      "path": ".tmux.conf",
      "runs": false,
      "sha256": "<the hash of a file the hub has>"
    }
  ],
  "agents": ["claude"],
  "skills": ["vercel-labs/agent-skills@react-best-practices"],
  "tools": ["go"]
}
```

`agents`, `skills` and `tools` are the lists a new setup starts with, and each can be left out. A `PUT` leaves the lists alone, whatever it names. [`PUT /api/setups/<id>`](hub.md#ask-for-a-setup) changes them.

A save the hub refuses for what it holds answers 422, with `troubles` that name each file, line and reason. One with a plain value that may be a secret answers 422 with `secrets`. To save it all the same, send it again with `"notSecret": [{"path": ".zshrc", "line": 3}]`. A key is refused either way.
