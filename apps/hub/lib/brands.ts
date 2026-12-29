import type { IconName, Icons } from "@/lib/brand-icons";
import { osOf } from "@/lib/machines";
import type { Host, Machine } from "@/lib/machines";
import { markOf } from "@/lib/marks";

/**
 * The grounds a brand mark is drawn on in each theme, as `--surface` and `--page` set them: a
 * service's tile sits on the surface, and a chip in a machine's header on the page.
 */
export const GROUNDS = {
  dark: { page: "#131211", surface: "#1b1a18" },
  light: { page: "#efede9", surface: "#fcfbf9" },
} as const;

/**
 * How far a mark's own colour must stand from every ground of a theme before the page draws it in
 * that colour: 3:1, what WCAG asks of a graphic a person must make out. Below it, a dark red on the
 * dark theme or a pale yellow on the light one is faint, so it is drawn in ink instead.
 */
export const LEAST_CONTRAST = 3;

interface BrandMark {
  readonly color: string;
  readonly fillRule?: "evenodd";
  readonly path: string;
  readonly transform?: string;
  readonly viewBox: string;
}

/**
 * Who makes something a machine runs or runs on: the name to show, what kind of thing it is, and
 * the mark to draw, or null where the page has no mark for it and draws a plain tile.
 */
export interface Brand {
  readonly kind: string | null;
  /** The page's own mark for devbox, drawn from its logo rather than a path. */
  readonly logo?: "devbox";
  /** The page's own mark for it, which it always has to hand. */
  readonly mark: BrandMark | null;
  /** Its simple-icons mark, drawn once that chunk has loaded. */
  readonly icon?: IconName;
  readonly name: string;
}

const channel = (hex: string, at: number) => {
  const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;

  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

const luminance = (hex: string) =>
  0.2126 * channel(hex, 1) +
  0.7152 * channel(hex, 3) +
  0.0722 * channel(hex, 5);

/** The WCAG contrast ratio between two `#rrggbb` colours. */
export const contrast = (one: string, other: string) => {
  const [low, high] = [luminance(one), luminance(other)].toSorted(
    (left, right) => left - right
  );

  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
};

const INK = "var(--fg)";

const toneOn = (
  hex: string,
  { page, surface }: { page: string; surface: string }
) =>
  Math.min(contrast(hex, page), contrast(hex, surface)) >= LEAST_CONTRAST
    ? hex
    : INK;

/** A brand's colour in each theme: its own, or ink where its own would be faint on that theme's grounds. */
export const colorOf = (hex: string) => {
  const own = `#${hex.toLowerCase()}`;
  const light = toneOn(own, GROUNDS.light);
  const dark = toneOn(own, GROUNDS.dark);

  return light === dark ? light : `light-dark(${light}, ${dark})`;
};

const fromIcon = ({ hex, path: drawn }: Icons[IconName]) => {
  const mark: BrandMark = {
    color: colorOf(hex),
    path: drawn,
    viewBox: "0 0 24 24",
  };

  return mark;
};

const fromCatalog = (id: string) => {
  const mark = markOf(id);

  return mark === null ? null : ({ ...mark, color: INK } satisfies BrandMark);
};

const brand = (name: string, kind: string | null, icon: IconName | null) => {
  const named = { kind, name, mark: null } satisfies Brand;

  return icon === null ? named : ({ ...named, icon } satisfies Brand);
};

/** Whether the page has a mark to draw for a brand, loaded or not. */
export const hasMark = (found: Brand) =>
  found.mark !== null || found.icon !== undefined;

/** The mark to draw for a brand, with the simple-icons marks once they have loaded. */
export const drawnMark = (found: Brand, icons: Icons | null) => {
  if (found.mark !== null) {
    return found.mark;
  }

  return found.icon === undefined || icons === null
    ? null
    : fromIcon(icons[found.icon]);
};

interface Rule {
  readonly brand: Brand;
  readonly match: RegExp;
}

const rule = (
  match: RegExp,
  name: string,
  kind: string | null,
  icon: IconName | null = null
) => ({ brand: brand(name, kind, icon), match }) satisfies Rule;

const DEVBOX: Brand = {
  kind: "devbox",
  logo: "devbox",
  mark: null,
  name: "devbox",
};

const SERVICES: readonly Rule[] = [
  rule(/^devbox-proxy$/u, "Proxy", "web server", "caddy"),
  { brand: DEVBOX, match: /^devbox(?:d|-[a-z0-9-]+)?$/u },
  {
    brand: { kind: "coding agents", mark: fromCatalog("t3"), name: "T3 Code" },
    match: /^t3code$/u,
  },
  {
    brand: { kind: "agent sessions", mark: fromCatalog("rex"), name: "Rex" },
    match: /^rex$/u,
  },
  rule(/^nginx$/u, "NGINX", "web server", "nginx"),
  rule(/^caddy(?:-api)?$/u, "Caddy", "web server", "caddy"),
  rule(/^(?:apache2|httpd)$/u, "Apache", "web server", "apache"),
  rule(/^openresty$/u, "OpenResty", "web server"),
  rule(/^haproxy$/u, "HAProxy", "load balancer", "haproxy"),
  rule(/^traefik$/u, "Traefik", "proxy", "traefikproxy"),
  rule(/^postgres(?:ql)?$/u, "PostgreSQL", "database", "postgresql"),
  rule(/^(?:mysql|mysqld)$/u, "MySQL", "database", "mysql"),
  rule(/^mariadb$/u, "MariaDB", "database", "mariadb"),
  rule(/^mongod$/u, "MongoDB", "database", "mongodb"),
  rule(/^clickhouse-server$/u, "ClickHouse", "database", "clickhouse"),
  rule(/^influxdb$/u, "InfluxDB", "database", "influxdb"),
  rule(/^redis(?:-server|-sentinel)?$/u, "Redis", "cache", "redis"),
  rule(/^valkey(?:-server)?$/u, "Valkey", "cache"),
  rule(/^memcached$/u, "Memcached", "cache"),
  rule(/^etcd$/u, "etcd", "key-value store", "etcd"),
  rule(/^rabbitmq-server$/u, "RabbitMQ", "message broker", "rabbitmq"),
  rule(/^kafka$/u, "Kafka", "message broker", "apachekafka"),
  rule(/^elasticsearch$/u, "Elasticsearch", "search", "elasticsearch"),
  rule(/^dockerd?$/u, "Docker", "container runtime", "docker"),
  rule(/^containerd$/u, "containerd", "container runtime", "containerd"),
  rule(/^podman$/u, "Podman", "container runtime"),
  rule(/^k3s(?:-agent)?$/u, "K3s", "Kubernetes", "k3s"),
  rule(/^kubelet$/u, "Kubernetes", "node agent", "kubernetes"),
  rule(/^portainer$/u, "Portainer", "containers", "portainer"),
  rule(/^sshd?$/u, "OpenSSH", "ssh"),
  rule(/^(?:cron|crond|cronie)$/u, "cron", "scheduler"),
  rule(/^atd$/u, "at", "scheduler"),
  rule(/^tailscaled$/u, "Tailscale", "VPN", "tailscale"),
  rule(/^wg-quick$/u, "WireGuard", "VPN", "wireguard"),
  rule(/^openvpn(?:-server|-client)?$/u, "OpenVPN", "VPN", "openvpn"),
  rule(/^cloudflared$/u, "Cloudflare Tunnel", "tunnel", "cloudflare"),
  rule(/^prometheus$/u, "Prometheus", "monitoring", "prometheus"),
  rule(
    /^(?:prometheus-node-exporter|node[_-]exporter)$/u,
    "Node exporter",
    "monitoring",
    "prometheus"
  ),
  rule(/^grafana(?:-server)?$/u, "Grafana", "dashboards", "grafana"),
  rule(/^netdata$/u, "Netdata", "monitoring", "netdata"),
  rule(/^uptime-kuma$/u, "Uptime Kuma", "monitoring", "uptimekuma"),
  rule(/^minio$/u, "MinIO", "object storage", "minio"),
  rule(/^syncthing$/u, "Syncthing", "file sync", "syncthing"),
  rule(/^php[0-9.]*-fpm$/u, "PHP-FPM", "app server", "php"),
  rule(/^gunicorn$/u, "Gunicorn", "app server", "gunicorn"),
  rule(/^pm2-.+$/u, "PM2", "process manager"),
  rule(/^ollama$/u, "Ollama", "models", "ollama"),
  rule(/^gitea$/u, "Gitea", "git server", "gitea"),
  rule(/^gitlab-runner$/u, "GitLab Runner", "CI runner", "gitlab"),
  rule(
    /^actions\.runner\..+$/u,
    "GitHub Actions",
    "CI runner",
    "githubactions"
  ),
  rule(/^jenkins$/u, "Jenkins", "CI server"),
  rule(/^vault$/u, "Vault", "secrets", "vault"),
  rule(/^consul$/u, "Consul", "service mesh", "consul"),
  rule(/^nomad$/u, "Nomad", "scheduler", "nomad"),
  rule(/^pihole-FTL$/u, "Pi-hole", "DNS", "pihole"),
  rule(/^dovecot$/u, "Dovecot", "mail", "dovecot"),
  rule(/^postfix$/u, "Postfix", "mail"),
  rule(/^cockpit$/u, "Cockpit", "admin", "cockpit"),
  rule(/^snapd$/u, "snapd", "packages", "snapcraft"),
  rule(/^certbot(?:-renew)?$/u, "Certbot", "certificates"),
  rule(/^fail2ban$/u, "Fail2Ban", "intrusion prevention"),
  rule(/^ufw$/u, "ufw", "firewall"),
  rule(/^apparmor$/u, "AppArmor", "security"),
  rule(/^(?:chrony|chronyd|systemd-timesyncd|ntp|ntpd)$/u, "Time", "clock"),
  rule(/^(?:rsyslog|syslog-ng|systemd-journald)$/u, "Journal", "logs"),
  rule(/^unattended-upgrades$/u, "Unattended upgrades", "updates"),
  rule(/^systemd-fsck$/u, "Disk check", "storage"),
  rule(/^(?:systemd-networkd|systemd-resolved)$/u, "Networking", "network"),
  rule(/^cloud-init(?:-local)?$/u, "cloud-init", "provisioning"),
  rule(/^(?:getty|serial-getty)$/u, "Console", "login"),
  rule(/^user(?:-runtime-dir)?$/u, "User manager", "systemd"),
  rule(/^(?:dbus|polkit)$/u, "System bus", "system"),
  rule(/^cups(?:-browsed)?$/u, "CUPS", "printing"),
  rule(/^logrotate$/u, "logrotate", "logs"),
  rule(/^systemd-.+$/u, "systemd", "system"),
];

/** A unit's name without `.service` and without the instance after `@`, as `postgresql@16-main.service` is `postgresql`. */
export const baseOf = (unit: string) =>
  unit.replace(/\.service$/u, "").split("@", 1)[0] ?? "";

/**
 * What the page knows of a systemd unit, from its base name: `postgresql@16-main.service` is
 * PostgreSQL, a database. The first rule that matches wins, so a narrow name comes before a broad
 * one. A unit it does not know is named by itself, with no kind and no mark.
 */
export const serviceBrand = (unit: string) => {
  const base = baseOf(unit);
  const found = SERVICES.find(({ match }) => match.test(base));

  return (
    found?.brand ?? ({ kind: null, mark: null, name: base } satisfies Brand)
  );
};

const SYSTEMS = new Map<string, IconName | null>([
  ["almalinux", "almalinux"],
  ["alpine", "alpinelinux"],
  ["arch", "archlinux"],
  ["centos", "centos"],
  ["debian", "debian"],
  ["dragonfly", null],
  ["fedora", null],
  ["freebsd", "freebsd"],
  ["gentoo", "gentoo"],
  ["kali", "kalilinux"],
  ["linuxmint", "linuxmint"],
  ["manjaro", "manjaro"],
  ["netbsd", null],
  ["nixos", "nixos"],
  ["openbsd", null],
  ["opensuse", "opensuse"],
  ["opensuse-leap", "opensuse"],
  ["opensuse-tumbleweed", "opensuse"],
  ["pop", "popos"],
  ["raspbian", "raspberrypi"],
  ["rhel", "redhat"],
  ["rocky", "rockylinux"],
  ["ubuntu", "ubuntu"],
  ["void", "voidlinux"],
]);

/**
 * The operating system a host's devboxd read from os-release, as a chip says it: its name and
 * version, such as `Ubuntu 24.04`, with its mark. A Linux the page does not know is drawn with
 * Linux's own, and one it knows but may not draw, such as Fedora, and a BSD with none, have no
 * mark. Null where devboxd sent none.
 */
export const osBrand = (os: Host["os"]) => {
  if (os === undefined || os.name.trim() === "") {
    return null;
  }

  const icon = SYSTEMS.has(os.id) ? (SYSTEMS.get(os.id) ?? null) : "linux";

  const version = os.version?.trim() ?? "";

  return brand(
    version === "" ? os.name : `${os.name} ${version}`,
    "operating system",
    icon
  );
};

const t3osBrand = (os: Host["os"]) =>
  os?.t3os === undefined
    ? null
    : ({
        kind: "operating system",
        mark: fromCatalog("t3"),
        name: `t3os ${os.t3os}`,
      } satisfies Brand);

const PLATFORMS = new Map<string, Brand>([
  ["freebsd", brand("FreeBSD", "operating system", "freebsd")],
  ["linux", brand("Linux", "operating system", "linux")],
  ["macos", brand("macOS", "operating system", "apple")],
  [
    "windows",
    {
      kind: "operating system",
      mark: {
        color: colorOf("0078D4"),
        path: "M1 1h10v10H1zM13 1h10v10H13zM1 13h10v10H1zM13 13h10v10H13z",
        viewBox: "0 0 24 24",
      },
      name: "Windows",
    },
  ],
]);

/**
 * The operating system a machine runs, as well as the hub can tell: what was read on it, with t3os
 * before the Ubuntu under it, else what Tailscale says it is, else a Mac by its kind. Null for a
 * machine the hub cannot place.
 */
export const systemBrand = (
  machine: Pick<Machine, "host" | "kind" | "os" | "tailscale">
) => {
  const os = osOf(machine);
  const read = t3osBrand(os) ?? osBrand(os);

  if (read !== null) {
    return read;
  }

  if (machine.kind === "wsl") {
    return PLATFORMS.get("linux") ?? null;
  }

  const said = machine.tailscale?.os.toLowerCase();
  const platform = said === undefined ? undefined : PLATFORMS.get(said);

  if (platform !== undefined) {
    return platform;
  }

  if (machine.kind === "mac") {
    return PLATFORMS.get("macos") ?? null;
  }

  return machine.kind === "windows" ? (PLATFORMS.get("windows") ?? null) : null;
};

interface Maker {
  readonly icon: IconName | null;
  readonly match: RegExp;
  readonly name: string;
}

const maker = (match: RegExp, name: string, icon: IconName | null = null) =>
  ({ icon, match, name }) satisfies Maker;

const VENDORS: readonly Maker[] = [
  maker(/^digitalocean(?![a-z])/iu, "DigitalOcean", "digitalocean"),
  maker(/^hetzner(?![a-z])/iu, "Hetzner", "hetzner"),
  maker(/^vultr(?![a-z])/iu, "Vultr", "vultr"),
  maker(/^(?:linode|akamai)(?![a-z])/iu, "Linode"),
  maker(/^ovh(?:cloud)?(?![a-z])/iu, "OVHcloud", "ovh"),
  maker(/^scaleway(?![a-z])/iu, "Scaleway", "scaleway"),
  maker(/^upcloud(?![a-z])/iu, "UpCloud", "upcloud"),
  maker(/^amazon ec2(?![a-z])/iu, "Amazon EC2"),
  maker(/^openstack(?![a-z])/iu, "OpenStack", "openstack"),
  maker(/^dell(?![a-z])/iu, "Dell", "dell"),
  maker(/^lenovo(?![a-z])/iu, "Lenovo", "lenovo"),
  maker(/^(?:hpe|hewlett[- ]packard enterprise)(?![a-z])/iu, "HPE"),
  maker(/^(?:hp|hewlett-packard)(?![a-z])/iu, "HP", "hp"),
  maker(/^apple(?![a-z])/iu, "Apple", "apple"),
  maker(/^intel(?![a-z])/iu, "Intel", "intel"),
  maker(/^framework(?![a-z])/iu, "Framework", "framework"),
  maker(/^asus(?:tek)?(?![a-z])/iu, "ASUS", "asus"),
  maker(/^micro-star(?![a-z])/iu, "MSI"),
  maker(/^supermicro(?![a-z])/iu, "Supermicro"),
  maker(/^raspberry pi(?![a-z])/iu, "Raspberry Pi", "raspberrypi"),
  maker(/^qemu(?![a-z])/iu, "QEMU", "qemu"),
  maker(/^innotek(?![a-z])/iu, "VirtualBox", "virtualbox"),
  maker(/^vmware(?![a-z])/iu, "VMware", "vmware"),
  maker(/^proxmox(?![a-z])/iu, "Proxmox", "proxmox"),
];

const PRODUCTS: readonly Maker[] = [
  maker(/^droplet$/iu, "DigitalOcean", "digitalocean"),
  maker(/^google compute engine$/iu, "Google Cloud", "googlecloud"),
  maker(/^openstack(?![a-z])/iu, "OpenStack", "openstack"),
  maker(/^virtualbox$/iu, "VirtualBox", "virtualbox"),
  maker(/^vmware(?![a-z])/iu, "VMware", "vmware"),
  maker(/^proxmox(?![a-z])/iu, "Proxmox", "proxmox"),
  maker(/^hvm domu$/iu, "Xen"),
  maker(/^kvm$/iu, "KVM"),
  maker(/^virtual machine$/iu, "Hyper-V"),
  maker(/^standard pc(?![a-z])/iu, "QEMU", "qemu"),
];

const GENERIC =
  /^(?:qemu|innotek|vmware|xen|red hat|microsoft|bochs|google)(?![a-z])/iu;

const FILLERS = new Set([
  "baseboardmanufacturer",
  "chassismanufacture",
  "chassismanufacturer",
  "default",
  "defaultstring",
  "desktop",
  "empty",
  "invalid",
  "laptop",
  "manufacturer",
  "na",
  "none",
  "notapplicable",
  "notavailable",
  "notdefined",
  "notebook",
  "notprovided",
  "notspecified",
  "oem",
  "oemdefault",
  "productname",
  "standard",
  "systemmanufacturer",
  "systemproductname",
  "systemversion",
  "tbd",
  "tbdbyoem",
  "tobedefinedbyoem",
  "tobefilled",
  "tobefilledbyoem",
  "type1family",
  "type1productconfigid",
  "undefined",
  "unknown",
  "vendor",
]);

const filler = (text: string) => {
  const key = text.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, "");

  return FILLERS.has(key) || /^(?:0*|x*|f*|1234567890?|0123456789)$/u.test(key);
};

const named = (text: string | null | undefined) => {
  const trimmed = text?.trim() ?? "";

  return filler(trimmed) ? null : trimmed;
};

const found = (makers: readonly Maker[], text: string | null) => {
  const hit =
    text === null ? undefined : makers.find(({ match }) => match.test(text));

  return hit === undefined ? null : brand(hit.name, "provider", hit.icon);
};

/**
 * Where a host runs, from what its firmware says: a cloud such as DigitalOcean by its vendor, a
 * hypervisor such as Proxmox by its product where the vendor is generic, a maker such as Dell, or
 * the vendor's own words where the page knows none of these. Null where devboxd sent no maker, or
 * the firmware names no one.
 */
export const providerBrand = (hardware: Host["hardware"]) => {
  const vendor = named(hardware?.vendor);
  const product = named(hardware?.product);

  if (vendor === null && product === null) {
    return null;
  }

  if (vendor === null || GENERIC.test(vendor)) {
    return (
      found(PRODUCTS, product) ??
      found(VENDORS, vendor) ??
      (vendor === null ? null : brand(vendor, "provider", null))
    );
  }

  return found(VENDORS, vendor) ?? brand(vendor, "provider", null);
};
