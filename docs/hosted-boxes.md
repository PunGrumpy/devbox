# Set up a hosted box

devbox has a start script for Upstash Box and one for instabox. Both run `devbox up` with the flags that box needs. On the hub page, **New machine**, **Make one at a provider** has both commands.

## Upstash Box

Only `/workspace` survives a rebuild, so the box sets itself up on every start. In the Upstash Console, under **Settings → Init Command**, paste:

```sh
d=/workspace/home/devbox; git -C $d pull -q --ff-only 2>/dev/null || git clone -q https://github.com/PunGrumpy/devbox $d; sh $d/scripts/upstash-start.sh
```

[`scripts/upstash-start.sh`](../scripts/upstash-start.sh) runs `devbox up --data /workspace/home --name upstash-<box name> --public-url https://<box id>-3773.preview.box.upstash.com`, with `--apps t3` until the box has saved a choice of apps, so a new box gets T3 Code and a box whose apps the hub changed keeps them. It logs to `/workspace/home/.devbox-logs/start.log`. The box writes the Init Command into `/workspace/home/.box/startup.sh` only when it starts. To run it again, pause and resume the box with the [`@upstash/box`](https://upstash.com/docs/box) SDK.

Upstash's GitHub connection logs gh in with an app token. To use your own account and keep it after a rebuild, log in once; the next start links `~/.config/gh` to it:

```sh
GH_CONFIG_DIR=/workspace/home/.config/gh gh auth login --web --git-protocol https
```

Save your [Git name and email](machine.md#your-git-name-and-email) in `/workspace/home/.config/git/config`, so a rebuild keeps them too.

The box has no AppArmor and blocks user namespaces, so Chrome runs with `--no-sandbox` and the container is the only isolation.

## instabox

Create a machine with T3 Code turned on, then run this on it, and again to update:

```sh
git -C ~/devbox pull -q --ff-only 2>/dev/null || git clone -q https://github.com/PunGrumpy/devbox ~/devbox; sh ~/devbox/scripts/instabox-setup.sh
```

[`scripts/instabox-setup.sh`](../scripts/instabox-setup.sh) turns off instabox's own `t3-instabox` unit and runs `devbox up --port 3774 --public-url https://3774-<id>.instabox.tech` with instabox's T3 data directory and `/data/workspace`, so threads carry over. It adds `--apps t3` while the machine has saved no choice of apps and its flags name none. Run it as the machine's own user: as root it stops, because root's home would hold devbox and T3 Code's data. Flags after it go to `devbox up`, such as `--name` or the hub's `--spoke --trust=<key> --hub-url <url>`. The [`pungrumpy` skills](agents.md#skills) come from the private `PunGrumpy/agents` repo and need your gh login: run `gh auth login --web --git-protocol https`, then the setup again.

`ssh.instabox.sh` cannot take your own SSH key. Log in with an `ibssh_` token as the user name, and keep it out of this repo. A new token revokes the old one: `npx instabox@latest ssh-token <machine> --ttl never`.
