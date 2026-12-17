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
bin=/usr/local/bin/devboxd

fail() {
  echo "devboxd: $*" >&2
  exit 1
}

[ "$(uname -s)" = Linux ] || fail "devboxd runs on Linux only for now, and this machine runs $(uname -s)"
[ -d /run/systemd/system ] || fail "devboxd needs systemd, and it does not run on this machine"
[ "$(id -u)" = 0 ] || fail "devboxd installs a system service, so run this as root: curl -fsSL $raw | DEVBOX_JOIN=<code> sudo --preserve-env=DEVBOX_JOIN sh -s -- --hub <hub>"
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
    --binary)
      [ "$n" -gt 0 ] || fail "--binary needs a value"
      binary=$1
      shift
      n=$((n - 1))
      ;;
    --binary=*) binary=${arg#*=} ;;
    --join | --join=*)
      fail "the join code goes in DEVBOX_JOIN, not --join, so no process list or sudo log shows it: curl -fsSL $raw | DEVBOX_JOIN=<code> sudo --preserve-env=DEVBOX_JOIN sh -s -- --hub <hub>"
      ;;
    *) set -- "$@" "$arg" ;;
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
  curl -fsSL --proto '=https' --tlsv1.2 -o "$tmp/$asset" "$url/$asset" || fail "cannot download $url/$asset"
  curl -fsSL --proto '=https' --tlsv1.2 -o "$tmp/SHA256SUMS" "$url/SHA256SUMS" || fail "cannot download $url/SHA256SUMS"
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
