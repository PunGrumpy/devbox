#!/bin/sh
set -eu
if [ "$(id -u)" -eq 0 ]; then
  echo "instabox-setup.sh: run this as the machine's user, not root, so T3 Code keeps instabox's data" >&2
  exit 1
fi
DEVBOX_HOME=$(cd "$(dirname "$0")/.." && pwd)
export DEVBOX_HOME
id=$(sed 's/^m_//' /etc/instabox/identity)
sudo -n sh -c 'systemctl disable --now t3-instabox.service; rm -rf /etc/systemd/system/t3-instabox.service.d/devbox.conf' || true
# Name T3 Code only on a machine that has saved no choice of apps and is not naming one now, so a rerun keeps what was chosen.
case " $* " in
*" --apps "* | *" --apps="*) ;;
*) [ -f "$HOME/.config/devbox/apps.json" ] || set -- --apps t3 "$@" ;;
esac
exec sh "$DEVBOX_HOME/install.sh" up --port 3774 --public-url "https://3774-$id.instabox.tech" \
  --base-dir "$HOME/.t3-instabox/$(cat /etc/machine-id)" --workspace /data/workspace "$@"
