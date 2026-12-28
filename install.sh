#!/bin/sh
set -eu

have() { command -v "$1" >/dev/null 2>&1; }
as_root() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo -n "$@"; fi; }
say() { echo "devbox: $*" >&2; }

stop() {
  say "$*"
  exit 1
}

# One argument as a word sh reads back whole, so a home such as /home/o'brien works.
quoted() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }

need() {
  have "$1" && return
  if have apt-get && { [ "$(id -u)" = 0 ] || sudo -n true >/dev/null 2>&1; }; then
    say "installing $1 with apt-get"
    as_root apt-get update -qq >&2
    as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends "$1" >&2
  elif have apt-get; then
    stop "$1 is required to $2. Ask an admin to run: sudo apt-get install -y $1"
  else
    stop "$1 is required to $2. Ask an admin to install the $1 package with this machine's package manager."
  fi
}

get_bun() {
  # bun's installer unpacks a zip and stops with "unzip is required" when there is none.
  need unzip "install bun"
  installer=$(curl -fsSL https://bun.sh/install) ||
    stop "could not download Bun's installer from https://bun.sh/install. Run this again once this machine reaches it."
  printf '%s\n' "$installer" | bash >&2 ||
    stop "Bun did not install. Its installer says why above."
  have bun || stop "Bun's installer ended, but there is no bun in $BUN_INSTALL/bin."
}

# Stops when this machine's Bun is older than the CLI's package.json, on stdin, says devbox runs on.
# The flags keep the .env and bunfig.toml of the folder somebody is in out of it, as in main.
must_run() {
  needs=$("$bun" --no-env-file --config=/dev/null -e '
    const { engines } = JSON.parse((await Bun.stdin.text()) || "{}");
    if (engines?.bun && !Bun.semver.satisfies(Bun.version, engines.bun)) console.log(engines.bun);
  ') || stop "$bun does not run. Install Bun again, from https://bun.sh."
  [ -z "$needs" ] ||
    stop "devbox needs Bun $needs, and $bun is $("$bun" --version). Run \`bun upgrade\`, then this again."
}

get_code() {
  if [ -e "$dir/.git" ]; then
    if [ -n "${DEVBOX_REPO:-}" ] && [ "$(git -C "$dir" remote get-url origin 2>/dev/null)" != "$DEVBOX_REPO" ]; then
      say "$dir came from another repository than DEVBOX_REPO, and still follows that one"
    fi
    # What a pull does, with a look at the new code between its two halves.
    fetched=
    if git -C "$dir" fetch -q >&2; then
      fetched=yes
      { git -C "$dir" show '@{upstream}:packages/cli/package.json' 2>/dev/null || true; } | must_run || exit 1
    fi
    { [ -n "$fetched" ] && git -C "$dir" merge -q --ff-only '@{upstream}' >&2; } ||
      say "could not update $dir, so it stays on $(git -C "$dir" rev-parse --short HEAD 2>/dev/null || echo "what it has")"
  else
    mkdir -p "$(dirname "$dir")"
    rmdir "$dir" 2>/dev/null || true
    if [ ! -e "$dir" ]; then
      # Beside it and then moved, so a clone that stops half way never passes for devbox.
      new=$(mktemp -d "$dir.XXXXXX")
      trap 'rm -rf "$new"' EXIT
      trap 'exit 130' HUP INT TERM
      git clone -q "$repo" "$new/devbox" >&2 || stop "could not download devbox. git says why above."
      mv "$new/devbox" "$dir"
      rm -rf "$new"
      trap - EXIT HUP INT TERM
    elif [ -d "$dir" ] && [ -z "$(ls -A "$dir")" ]; then
      # An empty volume, or a link to an empty directory: neither gives way to a directory moved in.
      git clone -q "$repo" "$dir" >&2 || stop "could not download devbox. git says why above."
    else
      stop "$dir holds something that is not devbox. Move it away, or set DEVBOX_HOME to another directory."
    fi
  fi
  [ -f "$dir/packages/cli/src/cli.ts" ] ||
    stop "$dir is not a whole copy of devbox. Move it away and run this again."
}

# Everything runs from here, so a download cut short runs nothing.
main() {
  repo=${DEVBOX_REPO:-https://github.com/PunGrumpy/devbox}
  dir=${DEVBOX_HOME:-$HOME/.devbox}
  export BUN_INSTALL="${BUN_INSTALL:-$HOME/.bun}"
  export PATH="$BUN_INSTALL/bin:$PATH"

  have bun || get_bun
  bun=$(command -v bun)
  need git "download devbox"
  get_code
  dir=$(cd "$dir" && pwd)
  must_run <"$dir/packages/cli/package.json"

  # Only the CLI. The hub page's own dependencies are much larger, and `devbox up --hub` installs them.
  # Next.js is one of them, and a peer of the CLI's too, so --omit=peer keeps it off.
  (cd "$dir" && "$bun" install --frozen-lockfile --production --filter devbox --omit=peer --silent) >&2 ||
    stop "devbox's dependencies did not install. Run this again, or \`bun install --frozen-lockfile\` in $dir to see why."

  cli=$dir/packages/cli/src/cli.ts
  command=$HOME/.local/bin/devbox
  # Bun reads .env and bunfig.toml from the folder somebody is in, and devbox is often run in a
  # project's. These flags keep that project's settings and preloads out of devbox.
  wrapper="#!/bin/sh
exec $(quoted "$bun") --no-env-file --config=/dev/null $(quoted "$cli") \"\$@\""
  if [ ! -x "$command" ] || [ "$(cat "$command" 2>/dev/null)" != "$wrapper" ]; then
    mkdir -p "$HOME/.local/bin"
    printf '%s\n' "$wrapper" >"$command.new"
    chmod 755 "$command.new"
    mv -f "$command.new" "$command"
  fi

  # Piped into sh, stdin is this script, so `devbox up` reads its answers from the terminal its
  # messages go to. On a machine that is set up it asks before it takes something off. On a fresh
  # one, DEVBOX_ASK=root has it ask one thing alone: whether devboxd may run as root.
  if [ ! -t 0 ] && [ -t 2 ]; then
    [ -f "$HOME/.config/devbox/machine.json" ] || export DEVBOX_ASK=root
    exec "$command" "$@" <&2
  fi
  exec "$command" "$@"
}

main "$@"
