import {
  siAlmalinux,
  siAlpinelinux,
  siApache,
  siApachekafka,
  siApple,
  siArchlinux,
  siAsus,
  siCaddy,
  siCentos,
  siClickhouse,
  siCloudflare,
  siCockpit,
  siConsul,
  siContainerd,
  siDebian,
  siDell,
  siDigitalocean,
  siDocker,
  siDovecot,
  siElasticsearch,
  siEtcd,
  siFedora,
  siFramework,
  siFreebsd,
  siGentoo,
  siGitea,
  siGithubactions,
  siGitlab,
  siGooglecloud,
  siGrafana,
  siGunicorn,
  siHaproxy,
  siHetzner,
  siHp,
  siInfluxdb,
  siIntel,
  siJenkins,
  siK3s,
  siKalilinux,
  siKubernetes,
  siLenovo,
  siLetsencrypt,
  siLinux,
  siLinuxmint,
  siManjaro,
  siMariadb,
  siMinio,
  siMongodb,
  siMsi,
  siMysql,
  siNetdata,
  siNginx,
  siNixos,
  siNomad,
  siOllama,
  siOpenbsd,
  siOpenstack,
  siOpensuse,
  siOpenvpn,
  siOvh,
  siPhp,
  siPihole,
  siPm2,
  siPodman,
  siPopos,
  siPortainer,
  siPostgresql,
  siPrometheus,
  siProxmox,
  siQemu,
  siRabbitmq,
  siRaspberrypi,
  siRedhat,
  siRedis,
  siRockylinux,
  siScaleway,
  siSnapcraft,
  siSupermicro,
  siSyncthing,
  siTailscale,
  siTraefikproxy,
  siUbuntu,
  siUpcloud,
  siUptimekuma,
  siVault,
  siVirtualbox,
  siVmware,
  siVoidlinux,
  siVultr,
  siWireguard,
} from "simple-icons";
import type { SimpleIcon } from "simple-icons";

import type { Host, Machine } from "@/lib/machines";
import { markOf } from "@/lib/marks";

/** The ground every brand mark is drawn on, as `--surface` sets it in each theme. */
export const SURFACE = { dark: "#191c17", light: "#ffffff" } as const;

/**
 * How far a mark's own colour must stand from the surface before the page draws it in that colour.
 * Below this, a near-black mark on the dark theme or a pale one on the light theme vanishes, so it
 * is drawn in ink instead.
 */
export const LEAST_CONTRAST = 2;

/** One drawn mark: an SVG path, and the colour to fill it with in CSS. */
export interface BrandMark {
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
  readonly mark: BrandMark | null;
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

const INK = "var(--ink)";

const toneOn = (hex: string, ground: string) =>
  contrast(hex, ground) >= LEAST_CONTRAST ? hex : INK;

/** A brand's colour in each theme: its own, or ink where its own would vanish on the surface. */
export const colorOf = (hex: string) => {
  const own = `#${hex.toLowerCase()}`;
  const light = toneOn(own, SURFACE.light);
  const dark = toneOn(own, SURFACE.dark);

  return light === dark ? light : `light-dark(${light}, ${dark})`;
};

const fromIcon = ({ hex, path: drawn }: SimpleIcon) =>
  ({
    color: colorOf(hex),
    path: drawn,
    viewBox: "0 0 24 24",
  }) satisfies BrandMark;

const fromCatalog = (id: string) => {
  const mark = markOf(id);

  return mark === null ? null : ({ ...mark, color: INK } satisfies BrandMark);
};

const brand = (name: string, kind: string | null, icon: SimpleIcon | null) =>
  ({
    kind,
    name,
    mark: icon === null ? null : fromIcon(icon),
  }) satisfies Brand;

interface Rule {
  readonly brand: Brand;
  readonly match: RegExp;
}

const rule = (
  match: RegExp,
  name: string,
  kind: string | null,
  icon: SimpleIcon | null = null
) => ({ brand: brand(name, kind, icon), match }) satisfies Rule;

const DEVBOX: Brand = {
  kind: "devbox",
  logo: "devbox",
  mark: null,
  name: "devbox",
};

const SERVICES: readonly Rule[] = [
  { brand: DEVBOX, match: /^devbox(?:d|-[a-z0-9-]+)?$/u },
  {
    brand: { kind: "coding agents", mark: fromCatalog("t3"), name: "T3 Code" },
    match: /^t3code$/u,
  },
  {
    brand: { kind: "agent sessions", mark: fromCatalog("rex"), name: "Rex" },
    match: /^rex$/u,
  },
  rule(/^nginx$/u, "NGINX", "web server", siNginx),
  rule(/^caddy(?:-api)?$/u, "Caddy", "web server", siCaddy),
  rule(/^(?:apache2|httpd)$/u, "Apache", "web server", siApache),
  rule(/^openresty$/u, "OpenResty", "web server"),
  rule(/^haproxy$/u, "HAProxy", "load balancer", siHaproxy),
  rule(/^traefik$/u, "Traefik", "proxy", siTraefikproxy),
  rule(/^postgres(?:ql)?$/u, "PostgreSQL", "database", siPostgresql),
  rule(/^(?:mysql|mysqld)$/u, "MySQL", "database", siMysql),
  rule(/^mariadb$/u, "MariaDB", "database", siMariadb),
  rule(/^mongod$/u, "MongoDB", "database", siMongodb),
  rule(/^clickhouse-server$/u, "ClickHouse", "database", siClickhouse),
  rule(/^influxdb$/u, "InfluxDB", "database", siInfluxdb),
  rule(/^redis(?:-server|-sentinel)?$/u, "Redis", "cache", siRedis),
  rule(/^valkey(?:-server)?$/u, "Valkey", "cache"),
  rule(/^memcached$/u, "Memcached", "cache"),
  rule(/^etcd$/u, "etcd", "key-value store", siEtcd),
  rule(/^rabbitmq-server$/u, "RabbitMQ", "message broker", siRabbitmq),
  rule(/^kafka$/u, "Kafka", "message broker", siApachekafka),
  rule(/^elasticsearch$/u, "Elasticsearch", "search", siElasticsearch),
  rule(/^dockerd?$/u, "Docker", "container runtime", siDocker),
  rule(/^containerd$/u, "containerd", "container runtime", siContainerd),
  rule(/^podman$/u, "Podman", "container runtime", siPodman),
  rule(/^k3s(?:-agent)?$/u, "K3s", "Kubernetes", siK3s),
  rule(/^kubelet$/u, "Kubernetes", "node agent", siKubernetes),
  rule(/^portainer$/u, "Portainer", "containers", siPortainer),
  rule(/^sshd?$/u, "OpenSSH", "ssh"),
  rule(/^(?:cron|crond|cronie)$/u, "cron", "scheduler"),
  rule(/^atd$/u, "at", "scheduler"),
  rule(/^tailscaled$/u, "Tailscale", "VPN", siTailscale),
  rule(/^wg-quick$/u, "WireGuard", "VPN", siWireguard),
  rule(/^openvpn(?:-server|-client)?$/u, "OpenVPN", "VPN", siOpenvpn),
  rule(/^cloudflared$/u, "Cloudflare Tunnel", "tunnel", siCloudflare),
  rule(/^prometheus$/u, "Prometheus", "monitoring", siPrometheus),
  rule(
    /^(?:prometheus-node-exporter|node[_-]exporter)$/u,
    "Node exporter",
    "monitoring",
    siPrometheus
  ),
  rule(/^grafana(?:-server)?$/u, "Grafana", "dashboards", siGrafana),
  rule(/^netdata$/u, "Netdata", "monitoring", siNetdata),
  rule(/^uptime-kuma$/u, "Uptime Kuma", "monitoring", siUptimekuma),
  rule(/^minio$/u, "MinIO", "object storage", siMinio),
  rule(/^syncthing$/u, "Syncthing", "file sync", siSyncthing),
  rule(/^php[0-9.]*-fpm$/u, "PHP-FPM", "app server", siPhp),
  rule(/^gunicorn$/u, "Gunicorn", "app server", siGunicorn),
  rule(/^pm2-.+$/u, "PM2", "process manager", siPm2),
  rule(/^ollama$/u, "Ollama", "models", siOllama),
  rule(/^gitea$/u, "Gitea", "git server", siGitea),
  rule(/^gitlab-runner$/u, "GitLab Runner", "CI runner", siGitlab),
  rule(
    /^actions\.runner\..+$/u,
    "GitHub Actions",
    "CI runner",
    siGithubactions
  ),
  rule(/^jenkins$/u, "Jenkins", "CI server", siJenkins),
  rule(/^vault$/u, "Vault", "secrets", siVault),
  rule(/^consul$/u, "Consul", "service mesh", siConsul),
  rule(/^nomad$/u, "Nomad", "scheduler", siNomad),
  rule(/^pihole-FTL$/u, "Pi-hole", "DNS", siPihole),
  rule(/^dovecot$/u, "Dovecot", "mail", siDovecot),
  rule(/^postfix$/u, "Postfix", "mail"),
  rule(/^cockpit$/u, "Cockpit", "admin", siCockpit),
  rule(/^snapd$/u, "snapd", "packages", siSnapcraft),
  rule(/^certbot(?:-renew)?$/u, "Certbot", "certificates", siLetsencrypt),
  rule(/^fail2ban$/u, "Fail2Ban", "intrusion prevention"),
  rule(/^ufw$/u, "ufw", "firewall"),
  rule(/^apparmor$/u, "AppArmor", "security"),
  rule(/^(?:chrony|chronyd|systemd-timesyncd|ntp|ntpd)$/u, "Time", "clock"),
  rule(/^(?:rsyslog|syslog-ng|systemd-journald)$/u, "Journal", "logs"),
  rule(/^unattended-upgrades$/u, "Unattended upgrades", "updates"),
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

const SYSTEMS = new Map<string, SimpleIcon>([
  ["almalinux", siAlmalinux],
  ["alpine", siAlpinelinux],
  ["arch", siArchlinux],
  ["centos", siCentos],
  ["debian", siDebian],
  ["fedora", siFedora],
  ["freebsd", siFreebsd],
  ["gentoo", siGentoo],
  ["kali", siKalilinux],
  ["linuxmint", siLinuxmint],
  ["manjaro", siManjaro],
  ["nixos", siNixos],
  ["openbsd", siOpenbsd],
  ["opensuse", siOpensuse],
  ["opensuse-leap", siOpensuse],
  ["opensuse-tumbleweed", siOpensuse],
  ["pop", siPopos],
  ["raspbian", siRaspberrypi],
  ["rhel", siRedhat],
  ["rocky", siRockylinux],
  ["ubuntu", siUbuntu],
  ["void", siVoidlinux],
]);

const BSD = new Set(["freebsd", "openbsd", "netbsd", "dragonfly"]);

/**
 * The operating system a host's devboxd read from os-release, as a chip says it: its name and
 * version, such as `Ubuntu 24.04`, with its mark. A Linux the page has no mark for is drawn with
 * Linux's own. Null where devboxd sent none.
 */
export const osBrand = (os: Host["os"]) => {
  if (os === undefined || os.name.trim() === "") {
    return null;
  }

  const icon = SYSTEMS.get(os.id) ?? (BSD.has(os.id) ? null : siLinux);

  const version = os.version?.trim() ?? "";

  return brand(
    version === "" ? os.name : `${os.name} ${version}`,
    "operating system",
    icon
  );
};

const PLATFORMS = new Map<string, Brand>([
  ["freebsd", brand("FreeBSD", "operating system", siFreebsd)],
  ["linux", brand("Linux", "operating system", siLinux)],
  ["macos", brand("macOS", "operating system", siApple)],
  ["windows", brand("Windows", "operating system", null)],
]);

/**
 * The operating system a machine runs, as well as the hub can tell: what its devboxd read, else
 * what Tailscale says it is, else a Mac by its kind. Null for a machine the hub cannot place.
 */
export const systemBrand = (
  machine: Pick<Machine, "host" | "kind" | "tailscale">
) => {
  const read = osBrand(machine.host?.os);

  if (read !== null) {
    return read;
  }

  const said = machine.tailscale?.os.toLowerCase();
  const platform = said === undefined ? undefined : PLATFORMS.get(said);

  if (platform !== undefined) {
    return platform;
  }

  if (machine.kind === "mac") {
    return PLATFORMS.get("macos") ?? null;
  }

  return machine.kind === "windows" || machine.kind === "wsl"
    ? (PLATFORMS.get(machine.kind === "wsl" ? "linux" : "windows") ?? null)
    : null;
};

interface Maker {
  readonly icon: SimpleIcon | null;
  readonly match: RegExp;
  readonly name: string;
}

const maker = (match: RegExp, name: string, icon: SimpleIcon | null = null) =>
  ({ icon, match, name }) satisfies Maker;

const VENDORS: readonly Maker[] = [
  maker(/^digitalocean/iu, "DigitalOcean", siDigitalocean),
  maker(/^hetzner/iu, "Hetzner", siHetzner),
  maker(/^vultr/iu, "Vultr", siVultr),
  maker(/^linode|^akamai/iu, "Linode"),
  maker(/^ovh/iu, "OVHcloud", siOvh),
  maker(/^scaleway/iu, "Scaleway", siScaleway),
  maker(/^upcloud/iu, "UpCloud", siUpcloud),
  maker(/^amazon/iu, "Amazon EC2"),
  maker(/^google/iu, "Google Cloud", siGooglecloud),
  maker(/^openstack/iu, "OpenStack", siOpenstack),
  maker(/^dell/iu, "Dell", siDell),
  maker(/^lenovo/iu, "Lenovo", siLenovo),
  maker(/^(?:hp|hewlett)/iu, "HP", siHp),
  maker(/^apple/iu, "Apple", siApple),
  maker(/^intel/iu, "Intel", siIntel),
  maker(/^framework/iu, "Framework", siFramework),
  maker(/^asus/iu, "ASUS", siAsus),
  maker(/^micro-star/iu, "MSI", siMsi),
  maker(/^supermicro/iu, "Supermicro", siSupermicro),
  maker(/^raspberry/iu, "Raspberry Pi", siRaspberrypi),
  maker(/^qemu/iu, "QEMU", siQemu),
  maker(/^innotek/iu, "VirtualBox", siVirtualbox),
  maker(/^vmware/iu, "VMware", siVmware),
];

const PRODUCTS: readonly Maker[] = [
  maker(/droplet/iu, "DigitalOcean", siDigitalocean),
  maker(/google compute engine/iu, "Google Cloud", siGooglecloud),
  maker(/openstack/iu, "OpenStack", siOpenstack),
  maker(/virtualbox/iu, "VirtualBox", siVirtualbox),
  maker(/vmware/iu, "VMware", siVmware),
  maker(/proxmox/iu, "Proxmox", siProxmox),
  maker(/hvm domu/iu, "Xen"),
  maker(/^kvm$/iu, "KVM"),
  maker(/^virtual machine$/iu, "Hyper-V"),
  maker(/^standard pc/iu, "QEMU", siQemu),
];

const GENERIC = /^(?:qemu|innotek|vmware|xen|red hat|microsoft|bochs)/iu;

const PLACEHOLDER =
  /^(?:to be filled|default string|system manufacturer|system product|o\.?e\.?m\.?|not specified|none|unknown|n\/a)/iu;

const named = (text: string | null | undefined) => {
  const trimmed = text?.trim() ?? "";

  return trimmed === "" || PLACEHOLDER.test(trimmed) ? null : trimmed;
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
