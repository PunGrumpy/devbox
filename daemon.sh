#!/bin/sh
# Installs devboxd, which reports this machine to a devbox hub, as a systemd service that runs as root:
#   curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/daemon.sh | sudo sh -s -- --hub https://hub.example.com --join <code>
# It touches only /usr/local/bin/devboxd, /etc/devbox, /var/lib/devbox, /var/log/devbox and
# /etc/systemd/system/devboxd.service, and `sudo devboxd uninstall` removes all five. It keeps
# /etc/devbox or /var/lib/devbox if another file is in it, and that file with it.
# --binary <path> installs that file instead of the latest release. Every other argument goes to
# `devboxd enroll`, but the join code goes in DEVBOX_JOIN, so no process list shows it.
set -eu
repo=${DEVBOX_REPO:-https://github.com/PunGrumpy/devbox}
bin=/usr/local/bin/devboxd

fail() {
  echo "devboxd: $*" >&2
  exit 1
}

[ "$(uname -s)" = Linux ] || fail "devboxd runs on Linux only for now, and this machine runs $(uname -s)"
[ -d /run/systemd/system ] || fail "devboxd needs systemd, and it does not run on this machine"
[ "$(id -u)" = 0 ] || fail "devboxd installs a system service, so run this as root: pipe it to sudo sh"
case $(uname -m) in
  x86_64 | amd64) arch=x64 ;;
  aarch64 | arm64) arch=arm64 ;;
  *) fail "devboxd is built for x86_64 and aarch64 only, and this machine is $(uname -m)" ;;
esac

binary=
n=$#
while [ "$n" -gt 0 ]; do
  arg=$1
  shift
  n=$((n - 1))
  case $arg in
    --binary | --join)
      [ "$n" -gt 0 ] || fail "$arg needs a value"
      value=$1
      shift
      n=$((n - 1))
      ;;
    --binary=* | --join=*) value=${arg#*=} ;;
    *)
      set -- "$@" "$arg"
      continue
      ;;
  esac
  case $arg in
    --binary*) binary=$value ;;
    *)
      DEVBOX_JOIN=$value
      export DEVBOX_JOIN
      ;;
  esac
done

tmp=$(mktemp -d)
new=$bin.new.$$
trap 'rm -rf "$tmp" "$new"' EXIT

if [ -z "$binary" ]; then
  command -v curl >/dev/null 2>&1 || fail "curl is required to download devboxd. Install it, or pass --binary <path>"
  asset=devboxd-linux-$arch
  url=$repo/releases/latest/download
  echo "devboxd: downloading $asset from $url" >&2
  curl -fsSL -o "$tmp/$asset" "$url/$asset" || fail "cannot download $url/$asset"
  curl -fsSL -o "$tmp/SHA256SUMS" "$url/SHA256SUMS" || fail "cannot download $url/SHA256SUMS"
  (cd "$tmp" && grep "  $asset\$" SHA256SUMS | sha256sum -c --status) ||
    fail "$asset does not match its sum in SHA256SUMS, so it was not installed"
  binary=$tmp/$asset
fi

[ -f "$binary" ] || fail "there is no file at $binary"

# A copy beside the binary, then a rename, so a running devboxd is never half-replaced.
mkdir -p "$(dirname "$bin")"
cp "$binary" "$new"
chown root:root "$new"
chmod 755 "$new"
before=
[ ! -f "$bin" ] || before=$(sha256sum <"$bin")
mv -f "$new" "$bin"
echo "devboxd: installed $bin" >&2

# enroll restarts devboxd only when its settings change, so a running one is restarted onto a new build here.
if [ "$(sha256sum <"$bin")" != "$before" ] && systemctl is-active --quiet devboxd.service; then
  systemctl restart devboxd.service
  echo "devboxd: restarted devboxd.service onto the new build" >&2
fi

"$bin" enroll "$@"
