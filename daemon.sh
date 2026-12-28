#!/bin/sh
# Installs devboxd, which reports this machine to a devbox hub, as a systemd service that runs as root:
#   curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/daemon.sh | DEVBOX_JOIN=<code> sudo --preserve-env=DEVBOX_JOIN sh -s -- --hub https://hub.example.com
# As root it touches only /usr/local/bin/devboxd, /etc/devbox, /var/lib/devbox, /var/log/devbox and
# /etc/systemd/system/devboxd.service, and `sudo devboxd uninstall` removes all five. It keeps
# /etc/devbox or /var/lib/devbox if another file is in it, and that file with it. With
# --workspace <user>, enroll also runs that user's own `devbox workspace adopt`, as that user.
# --binary <path> installs that file instead of the latest release. Every other argument goes to
# `devboxd enroll`. The join code reaches it only in DEVBOX_JOIN, which sudo passes on and logs
# nothing of, so it is in no process's arguments. --join is refused.
set -eu
repo=${DEVBOX_REPO:-https://github.com/PunGrumpy/devbox}
raw=https://raw.githubusercontent.com/PunGrumpy/devbox/main/daemon.sh
again="curl -fsSL $raw | DEVBOX_JOIN=<code> sudo --preserve-env=DEVBOX_JOIN sh -s -- --hub <hub>"
bin=/usr/local/bin/devboxd
token=/var/lib/devbox/hub-join

fail() {
  echo "devboxd: $*" >&2
  exit 1
}

download() {
  curl -fsSL --proto '=https' --tlsv1.2 --connect-timeout 30 --speed-limit 1 --speed-time 60 -o "$2" "$1" ||
    fail "cannot download $1"
}

# Whether devboxd.service runs a file that is no longer the one at $bin.
runs_another() {
  systemctl is-active --quiet devboxd.service || return 1
  pid=$(systemctl show --property=MainPID --value devboxd.service)
  [ "$(readlink "/proc/$pid/exe")" != "$(readlink -f "$bin")" ]
}

# The shell reads all of main before it runs any of it, so a download of this script that is cut short does nothing.
main() {
  [ "$(uname -s)" = Linux ] || fail "devboxd runs on Linux only for now, and this machine runs $(uname -s)"
  [ -d /run/systemd/system ] || fail "devboxd needs systemd, and it does not run on this machine"
  [ "$(id -u)" = 0 ] || fail "devboxd installs a system service, so run this as root: $again"
  case $(uname -m) in
    x86_64 | amd64) arch=x64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) fail "devboxd is built for x86_64 and aarch64 only, and this machine is $(uname -m)" ;;
  esac

  binary=
  hub=
  state=
  n=$#
  while [ "$n" -gt 0 ]; do
    arg=$1
    shift
    n=$((n - 1))
    case $arg in
      --binary)
        [ "$n" -gt 0 ] || fail "--binary needs a value"
        binary=$1
        shift
        n=$((n - 1))
        continue
        ;;
      --binary=*)
        binary=${arg#*=}
        continue
        ;;
      --join | --join=*)
        fail "the join code goes in DEVBOX_JOIN, not --join, so no process list or sudo log shows it: $again"
        ;;
      --hub | --hub=*) hub=given ;;
      --state | --state=*) state=given ;;
    esac
    set -- "$@" "$arg"
  done

  # devboxd v0.2.0 and older run what the bunfig.toml of the folder they start in names, as root here.
  case $binary in
    "" | /*) ;;
    *) binary=$PWD/$binary ;;
  esac
  cd /

  [ -n "$hub" ] || fail "name the hub this machine reports to with --hub: $again"
  [ -n "${DEVBOX_JOIN:-}" ] || [ -n "$state" ] || [ -s "$token" ] ||
    fail "this machine has not joined a hub yet, and no code came in DEVBOX_JOIN. Make one on the hub's page, and keep --preserve-env, which has sudo pass it on: $again"

  for old in "$bin".new.*; do
    kill -0 "${old##*.}" 2>/dev/null || rm -f "$old"
  done

  tmp=$(mktemp -d)
  new=$bin.new.$$
  trap 'rm -rf "$tmp" "$new"' EXIT
  trap 'exit 1' HUP INT TERM

  if [ -z "$binary" ]; then
    command -v curl >/dev/null 2>&1 || fail "curl is required to download devboxd. Install it, or pass --binary <path>"
    asset=devboxd-linux-$arch
    url=$repo/releases/latest/download
    echo "devboxd: downloading $asset from $url" >&2
    download "$url/$asset" "$tmp/$asset"
    download "$url/SHA256SUMS" "$tmp/SHA256SUMS"
    sum=$(sha256sum <"$tmp/$asset") || fail "cannot read $tmp/$asset"
    [ "$(grep "  $asset\$" "$tmp/SHA256SUMS")" = "${sum%% *}  $asset" ] ||
      fail "$asset does not match its sum in SHA256SUMS, so it was not installed"
    binary=$tmp/$asset
  fi

  [ -f "$binary" ] || fail "there is no file at $binary"

  if [ -f "$bin" ] && [ "$(sha256sum <"$binary")" = "$(sha256sum <"$bin")" ]; then
    echo "devboxd: $bin is already this build" >&2
  else
    # A copy beside the binary, then a rename, so a running devboxd is never half-replaced.
    mkdir -p "$(dirname "$bin")"
    cp "$binary" "$new" || fail "cannot write $new, so nothing was installed"
    chown root:root "$new"
    chmod 755 "$new"
    "$new" --version >/dev/null || fail "the devboxd at $binary does not run on this machine, so it was not installed"
    mv -f "$new" "$bin"
    echo "devboxd: installed $bin" >&2
  fi

  # enroll restarts devboxd only when its settings change, so one that runs an older file is restarted here.
  if runs_another; then
    systemctl restart devboxd.service
    echo "devboxd: restarted devboxd.service onto the new build" >&2
  fi

  "$bin" enroll "$@"
}

main "$@"
