# Set up a hosted box

Upstash Box and instabox each have a start script that runs `devbox up` with the flags the box needs, T3 Code among its apps. On the hub, **New machine**, **Make one at a provider** has both commands.

## Upstash Box

Only `/workspace` survives a rebuild, so the box sets itself up on every start. In the Upstash Console, under **Settings → Init Command**, paste:

```sh
d=/workspace/home/devbox; git -C $d pull -q --ff-only 2>/dev/null || git clone -q https://github.com/PunGrumpy/devbox $d; sh $d/scripts/upstash-start.sh
```

[`scripts/upstash-start.sh`](../scripts/upstash-start.sh) keeps devbox's data in `/workspace/home`, serves T3 Code at `https://<box id>-3773.preview.box.upstash.com`, and logs to `/workspace/home/.devbox-logs/start.log`. It asks nothing, so a new box has T3 Code and no agent. Name yours once, on the box, and every later start keeps them:

```sh
devbox up --agents claude,codex
```

To run the start script again, pause and resume the box with the [`@upstash/box`](https://upstash.com/docs/box) SDK.

Upstash's GitHub connection logs gh in with an app token. To use your own account and keep it after a rebuild, log in once:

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

[`scripts/instabox-setup.sh`](../scripts/instabox-setup.sh) takes over from instabox's own T3 Code with its threads, at `https://3774-<id>.instabox.tech`. Run it as the machine's own user, since it stops as root. The first run asks which agents to install. Flags after it go to `devbox up`, such as `--agents claude,codex`, `--name` or the hub's `--spoke --trust=<key> --hub-url <url>`.

`ssh.instabox.sh` cannot take your own SSH key. Log in with an `ibssh_` token as the user name, which `npx instabox@latest ssh-token <machine> --ttl never` makes. Keep it out of any repo. A new token revokes the old one.
