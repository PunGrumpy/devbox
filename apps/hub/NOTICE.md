# Marks

The hub page draws each agent, app and tool beside its name with that project's own mark, from `lib/marks.ts`, and each service, operating system and maker a machine reports with its own, from `lib/brands.ts`. Each mark is a single path in one colour, so every one of them is changed from its source: recoloured, to the text beside it or to the brand's own colour where that stands out from the page, and scaled and cropped to where it is drawn. Devin's three colours and Antigravity's gradient are drawn in that one colour too. The marks stay the trademarks of their owners, and drawing one does not mean its owner endorses devbox.

simple-icons is released under CC0-1.0, but not every icon in it is: its data gives a licence for some icons, and `test/mark-licences.test.ts` reads that licence for every mark the page imports and fails for one this file does not list under it.

| Mark | Source | Licence |
| --- | --- | --- |
| Claude Code, OpenCode, Node.js, Python, uv, Go | [simple-icons](https://github.com/simple-icons/simple-icons) 16.39.0 | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| AlmaLinux, Alpine Linux, Apple, Arch Linux, ASUS, Backblaze, Caddy, CentOS, ClickHouse, Cloudflare, Cockpit, Consul, containerd, Dell, DigitalOcean, Discord, Docker, Dovecot, Elasticsearch, etcd, Framework, FreeBSD, Gitea, GitHub, GitHub Actions, GitLab, Google Cloud, Grafana, Gunicorn, HAProxy, Hetzner, HP, InfluxDB, Intel, K3s, Kali Linux, Kubernetes, Lenovo, Linux, Linux Mint, Manjaro, MariaDB, MinIO, Model Context Protocol, MongoDB, MySQL, Netdata, NGINX, Nomad, ntfy, Ollama, OpenStack, openSUSE, OpenVPN, OVH, Pi-hole, Pop!_OS, Portainer, PostgreSQL, Prometheus, Proxmox, QEMU, RabbitMQ, Raspberry Pi, Red Hat, Redis, Scaleway, Syncthing, Tailscale, Traefik Proxy, Ubuntu, UpCloud, Upstash, Uptime Kuma, Vault, VirtualBox, VMware, Void Linux, Vultr, WireGuard | [simple-icons](https://github.com/simple-icons/simple-icons) 16.40.0, whose data gives none of these a licence of its own | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/), simple-icons' own |
| Apache, Apache Kafka | [simple-icons](https://github.com/simple-icons/simple-icons) 16.40.0, from the [Apache Software Foundation](https://www.apache.org/logos/) | Apache-2.0, in [`licenses/Apache-2.0.txt`](licenses/Apache-2.0.txt) |
| Debian | [simple-icons](https://github.com/simple-icons/simple-icons) 16.40.0, from the [Debian Open Use Logo](https://www.debian.org/logos/), Copyright (c) 1999 Software in the Public Interest, Inc. | [CC-BY-SA-3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| Snapcraft | [simple-icons](https://github.com/simple-icons/simple-icons) 16.40.0, from Canonical's [design resources](https://design.ubuntu.com/resources) | [CC-BY-SA-3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| Gentoo | [simple-icons](https://github.com/simple-icons/simple-icons) 16.40.0, from the [dark/mono vector "g"](https://wiki.gentoo.org/wiki/Project:Artwork/Artwork) by Lennart Andre Rolland and Gentoo Foundation, Inc. | [CC-BY-SA-2.5](https://creativecommons.org/licenses/by-sa/2.5/) |
| PHP | [simple-icons](https://github.com/simple-icons/simple-icons) 16.40.0, from the [PHP logo](https://www.php.net/download-logos.php) by Colin Viebrock | [CC-BY-SA-4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| Rocky Linux | [simple-icons](https://github.com/simple-icons/simple-icons) 16.40.0, from the Rocky Linux project's [branding](https://github.com/rocky-linux/branding) | [CC-BY-SA-4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| NixOS | [simple-icons](https://github.com/simple-icons/simple-icons) 16.40.0, from "NixOS Logo" by Simon Frankau, Tim Cuthbertson and Daniel Baker, maintained by the NixOS Marketing Team, in [nixos/branding](https://github.com/NixOS/branding) | [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) |
| herdr | [ogulcancelik/herdr](https://github.com/ogulcancelik/herdr) `assets/logo.svg` | Apache-2.0, in [`licenses/Apache-2.0.txt`](licenses/Apache-2.0.txt) |
| Orca | [stablyai/orca](https://github.com/stablyai/orca) `resources/logo.svg`, Copyright (c) 2026 Lovecast Inc. | MIT, below |
| Rust | [rust-lang/rust-artwork](https://github.com/rust-lang/rust-artwork) `logo/rust-logo-single-path.svg`, by the Rust Foundation | [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) |
| Codex, Devin, Antigravity CLI, Grok Build | [svgl](https://svgl.app) `library/codex_light.svg`, `devin.svg`, `antigravity.svg` and `grok-light.svg` | No open licence. Each is its owner's trademark: OpenAI, Cognition, Google and xAI |
| Rex | The mark in the header of [superlogical.com/rex](https://www.superlogical.com/rex) | No open licence. Superlogical's trademark |
| agent-browser, Board | Vercel's triangle, from [Vercel's brand assets](https://vercel.com/geist/brands) | No open licence. Vercel's trademark |

The marks with no open licence are drawn only to name the product a machine runs.

Each mark under a CC BY or CC BY-SA licence is changed as the first paragraph says. Each one under CC BY-SA is offered, as changed here, under the licence it came with.

Two marks simple-icons carries are not drawn. Let's Encrypt's is under CC-BY-NC-4.0, which forbids commercial use, so Certbot gets a key icon; Certbot is the EFF's, and simple-icons has no mark for it. Fedora's licence is its own, and Fedora's trademark guidelines forbid altering the mark and do not plainly allow drawing it to name the system a machine runs, so Fedora is named without it.

The Rust logo is also a trademark of the Rust Foundation, used here under its [trademark policy](https://rustfoundation.org/policy/rust-trademark-policy/) to name the Rust toolchain a machine installs.

## Glyphs

The filled glyphs on the tabs, the panels' heads and the tables' columns, and the ones that stand for Slack and for a webhook of another service, are the fill weight of [Phosphor Icons](https://github.com/phosphor-icons/core) 2.1.1, and the line glyphs of the pages in the sidebar and in search are its regular weight, under the MIT licence below, each path copied as it ships into `components/icons.tsx`.

## The signs in the worlds of the Factory

The Factory's worlds write their signs in seven fonts, in `world`. Each file is cut down from its source to the letters the signs use, saved as WOFF2, and loaded under a name of its own.

| Files | Source | Licence |
| --- | --- | --- |
| `market/fonts/sign.woff2`, `market/fonts/sign-thai.woff2` | [Mitr](https://github.com/cadsondemak/mitr) SemiBold, Copyright 2015 The Mitr Project Authors | OFL-1.1, in [`licenses/OFL-1.1-mitr.txt`](licenses/OFL-1.1-mitr.txt) |
| `market/fonts/brush.woff2` | [Pattaya](https://github.com/cadsondemak/pattaya) Regular, Copyright (c) 2015 Cadson Demak, (c) 2010 Pablo Impallari, (c) 2010, 2011 Alexei Vanyashin, with Reserved Font Name Lobster | OFL-1.1, in [`licenses/OFL-1.1-pattaya.txt`](licenses/OFL-1.1-pattaya.txt) |
| `market/fonts/hand.woff2` | [Mali](https://github.com/cadsondemak/Mali) Bold, Copyright 2018 The Mali Project Authors | OFL-1.1, in [`licenses/OFL-1.1-mali.txt`](licenses/OFL-1.1-mali.txt) |
| `hq/fonts/sign.woff2`, `hq/fonts/sign-thai.woff2` | [Prompt](https://github.com/cadsondemak/prompt) SemiBold, Copyright (c) 2015, Cadson Demak (info@cadsondemak.com) | OFL-1.1, in [`licenses/OFL-1.1-prompt.txt`](licenses/OFL-1.1-prompt.txt) |
| `factory/fonts/sign.woff2` | [Saira Stencil One](https://github.com/Omnibus-Type/Saira) Regular, Copyright 2019 The Saira Stencil Project Authors | OFL-1.1, in [`licenses/OFL-1.1-saira.txt`](licenses/OFL-1.1-saira.txt) |
| `factory/fonts/plate.woff2`, `factory/fonts/plate-thai.woff2`, `launch/fonts/chakra.woff2`, `launch/fonts/chakra-thai.woff2` | [Chakra Petch](https://github.com/m4rc1e/Chakra-Petch) Bold, Copyright 2018 The Chakra Petch Project Authors | OFL-1.1, in [`licenses/OFL-1.1-chakra.txt`](licenses/OFL-1.1-chakra.txt) |
| `kitchen/fonts/chonburi.woff2`, `kitchen/fonts/chonburi-thai.woff2` | [Chonburi](https://github.com/cadsondemak/chonburi) Regular, Copyright (c) 2015, Cadson Demak (info@cadsondemak.com) | OFL-1.1, in [`licenses/OFL-1.1-chonburi.txt`](licenses/OFL-1.1-chonburi.txt) |

The worlds are drawn with [three.js](https://github.com/mrdoob/three.js) 0.188.0, under the MIT licence below. Their models are written in code, in `world`, and come from nobody else.

## The tools Add finds

The names, the commands and the descriptions in [`registry/tools.json`](registry/tools.json) come from the registry of [mise](https://github.com/jdx/mise), under the MIT licence below.

## Phosphor's licence

MIT License

Copyright (c) 2023 Phosphor Icons

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Orca's licence

MIT License

Copyright (c) 2026 Lovecast Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## three.js's licence

MIT License

Copyright (c) 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## mise's licence

MIT License

Copyright (c) 2025 Jeff Dickey

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
