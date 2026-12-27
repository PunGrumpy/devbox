# Make a machine at a cloud provider

`devbox provision` makes a machine from a blueprint: one JSON file that says where the machine is made, who signs in, which packages and dotfiles it has from its first boot, and which hub it joins. It runs [OpenTofu](https://opentofu.org), or Terraform when OpenTofu is missing. The state and the provider's credentials stay on your own computer, and the hub gets neither.

It needs a [hub on Cloudflare](cloudflare.md), and an image with systemd, apt or dnf, and cloud-init. The machine joins the hub through [`devboxd`](daemon.md).

## Write a blueprint

**New machine**, **Make one at a provider** on the hub writes one for you, with the hub's key filled in. It holds no secret, so it can sit in a repo.

```json
{
  "name": "edge-7",
  "provider": {
    "kind": "hetzner",
    "type": "cx23",
    "location": "nbg1",
    "image": "ubuntu-24.04"
  },
  "user": "dev",
  "sshKeys": ["ssh-ed25519 AAAA... dev@laptop"],
  "packages": ["ripgrep", "tmux"],
  "dotfiles": {
    "kind": "chezmoi",
    "repo": "https://github.com/example/dotfiles"
  },
  "hub": {
    "url": "https://hub.example.com",
    "trust": "<hub key>",
    "ops": ["journal", "updates"]
  }
}
```

| Field | What it is |
| --- | --- |
| `name` | The machine's name on the hub and at the provider, and its hostname |
| `provider` | Where it is made. See [Providers](#providers) |
| `user` | The user you sign in as, with sudo and no password. Not `root` |
| `sshKeys` | One or more public keys that sign in as `user`. Password sign-in and root sign-in are off |
| `packages` | Optional. System packages to install, beside `ca-certificates`, `curl` and `git`. For [projects](projects.md#get-a-machine-ready) on Ubuntu, or Debian 13 and newer, add `docker.io` and `docker-buildx` |
| `dotfiles` | Optional. See [Dotfiles](#dotfiles) |
| `hub.url` | The hub it joins |
| `hub.trust` | The hub's key |
| `hub.ops` | Optional. The [root ops](daemon.md#root-ops-a-hub-can-ask-for) the hub may ask for. None when left out |

### Providers

| `kind` | Fields | Credentials in your environment |
| --- | --- | --- |
| `hetzner` | `type`, `location`, `image` | `HCLOUD_TOKEN` |
| `digitalocean` | `size`, `region`, `image` | `DIGITALOCEAN_TOKEN` |
| `openstack` | `flavor`, `image`, `network`, and `securityGroups`, which is optional | `OS_CLOUD`, or the `OS_*` variables of an RC file |

### Dotfiles

- `{"kind": "chezmoi", "repo": "https://…"}` installs [chezmoi](https://www.chezmoi.io) for the user and runs `chezmoi init --apply` with the repo.
- `{"kind": "script", "repo": "https://…", "run": "install.sh"}` clones the repo to `~/.dotfiles` and runs that script there, which must be executable.

Both run as `user`, once, at the first boot. The repo must be public: a blueprint has no place for a login. For a private repo, leave `dotfiles` out and set it up once you have signed in.

## Make the machine

Make a one-time code for the machine's name on the same page. It works for ten minutes. Then:

```sh
read -rs DEVBOX_JOIN && export DEVBOX_JOIN
devbox provision apply edge-7.json
unset DEVBOX_JOIN
```

It shows the plan and asks before it applies it. `--yes` skips the question. On its first boot the machine joins the hub, and then sets up its dotfiles, so a broken dotfiles repo still leaves you a machine the hub can see. `/var/log/cloud-init-output.log` on the machine says how each step went.

Terraform keeps the join code in its state, and the provider keeps it in the machine's user data. The code is spent once the machine joins, or after ten minutes.

Run `apply` again after you change the blueprint. The provider changes what it can on the running machine, and a machine that is there needs no code. A change that would replace the machine, and so lose its disk, is refused. The user, keys, packages and dotfiles apply to the first boot alone, so changing them does nothing to a machine that is there.

`devbox provision destroy edge-7.json` destroys the machine and its disk, after it asks. Remove the machine on the hub too.

## Where the state is

The module and its state are in `~/.local/state/devbox/provision/<provider>/<name>`, in a folder only you can open. Back it up: without the state, devbox does not know the machine is its own.

## Keep the state somewhere else

`devbox provision render edge-7.json --out ./edge-7` writes `main.tf.json` and `cloud-config.yaml` and runs nothing. Add your own backend in a file beside them, and pass the code as `TF_VAR_join_code`.
