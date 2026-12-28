import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import * as simpleIcons from "simple-icons";
import type { SimpleIcon } from "simple-icons";

import { ICONS } from "@/lib/brand-icons";
import {
  colorOf,
  contrast,
  drawnMark,
  GROUNDS,
  LEAST_CONTRAST,
  osBrand,
  providerBrand,
  serviceBrand,
  systemBrand,
} from "@/lib/brands";
import type { Brand } from "@/lib/brands";
import type { Host } from "@/lib/machines";

const isIcon = (value: unknown): value is SimpleIcon =>
  typeof value === "object" &&
  value !== null &&
  "hex" in value &&
  "title" in value;

const tailnet = (os: string) => ({
  dns: "host-1.tail1234.ts.net",
  ip: "tailscale-ip-1",
  lastSeen: null,
  online: true,
  os,
});

const HOST: Host = {
  disks: [],
  ops: [],
  ports: [],
  processes: [],
  receivedAt: "2026-12-09T12:00:00.000Z",
  root: true,
  services: [],
  swap: null,
  updates: null,
};

const drawnOf = (brand: Brand | null) =>
  brand === null ? null : drawnMark(brand, ICONS);

const named = (unit: string) => {
  const found = serviceBrand(unit);

  return {
    drawn: drawnOf(found) !== null,
    kind: found.kind,
    name: found.name,
  };
};

describe("a service's brand", () => {
  test.each([
    ["postgresql@16-main.service", "PostgreSQL", "database"],
    ["postgresql.service", "PostgreSQL", "database"],
    ["redis-server.service", "Redis", "cache"],
    ["redis.service", "Redis", "cache"],
    ["nginx.service", "NGINX", "web server"],
    ["caddy.service", "Caddy", "web server"],
    ["apache2.service", "Apache", "web server"],
    ["httpd.service", "Apache", "web server"],
    ["mysql.service", "MySQL", "database"],
    ["mariadb.service", "MariaDB", "database"],
    ["docker.service", "Docker", "container runtime"],
    ["containerd.service", "containerd", "container runtime"],
    ["tailscaled.service", "Tailscale", "VPN"],
    ["cloudflared.service", "Cloudflare Tunnel", "tunnel"],
    ["prometheus-node-exporter.service", "Node exporter", "monitoring"],
    ["grafana-server.service", "Grafana", "dashboards"],
    ["php8.3-fpm.service", "PHP-FPM", "app server"],
    ["t3code.service", "T3 Code", "coding agents"],
    ["wg-quick@wg0.service", "WireGuard", "VPN"],
    ["postgres", "PostgreSQL", "database"],
    ["dockerd", "Docker", "container runtime"],
  ])("%s is %s, a %s, with its mark", (unit, name, kind) => {
    expect(named(unit)).toEqual({ drawn: true, kind, name });
  });

  test.each([
    ["ssh.service", "OpenSSH", "ssh"],
    ["sshd.service", "OpenSSH", "ssh"],
    ["cron.service", "cron", "scheduler"],
    ["crond.service", "cron", "scheduler"],
    ["memcached.service", "Memcached", "cache"],
    ["fail2ban.service", "Fail2Ban", "intrusion prevention"],
    ["systemd-journald.service", "Journal", "logs"],
    ["certbot-renew.service", "Certbot", "certificates"],
  ])(
    "%s is known as %s, a %s, though no mark is drawn for it",
    (unit, name, kind) => {
      expect(named(unit)).toEqual({ drawn: false, kind, name });
    }
  );

  test("devbox's own units are drawn with devbox's logo", () => {
    for (const unit of [
      "devboxd.service",
      "devbox-spoke.service",
      "devbox-updates.service",
    ]) {
      expect(serviceBrand(unit)).toMatchObject({
        logo: "devbox",
        name: "devbox",
      });
    }
  });

  test("a unit the page does not know is named by itself, with no kind and no mark", () => {
    expect(named("acme-billing@blue.service")).toEqual({
      drawn: false,
      kind: null,
      name: "acme-billing",
    });
  });

  test("a name that only starts like a known one is not taken for it", () => {
    expect(named("nginx-exporter.service").name).toBe("nginx-exporter");
    expect(named("sshguard.service").name).toBe("sshguard");
  });
});

describe("a machine's operating system", () => {
  test("reads its name and version with its mark", () => {
    expect(
      osBrand({ id: "ubuntu", name: "Ubuntu", version: "24.04" })
    ).toMatchObject({ name: "Ubuntu 24.04" });
    expect(
      drawnOf(osBrand({ id: "ubuntu", name: "Ubuntu", version: "24.04" }))
    ).not.toBeNull();
  });

  test("leaves the version out where os-release has none, and draws an unknown Linux with Linux's mark", () => {
    const arch = osBrand({ id: "arch", name: "Arch Linux", version: null });
    const odd = osBrand({ id: "acmeos", name: "Acme OS", version: "1" });

    expect(arch?.name).toBe("Arch Linux");
    expect(odd?.name).toBe("Acme OS 1");
    expect(drawnOf(odd)?.path).toBe(
      drawnOf(osBrand({ id: "linux", name: "Linux", version: null }))?.path
    );
  });

  test("is named without a mark where the page may not draw its owner's", () => {
    expect(
      osBrand({ id: "fedora", name: "Fedora Linux", version: "41" })
    ).toMatchObject({
      kind: "operating system",
      mark: null,
      name: "Fedora Linux 41",
    });
    expect(
      osBrand({ id: "openbsd", name: "OpenBSD", version: "7.6" })?.mark
    ).toBeNull();
  });

  test("is nothing where devboxd sent none", () => {
    expect(osBrand(undefined)).toBeNull();
  });

  test("a WSL report identifies Linux even on the Windows tailnet client", () => {
    const tailscale = tailnet("windows");

    expect(systemBrand({ kind: "wsl", tailscale })?.name).toBe("Linux");
    expect(systemBrand({ kind: "windows", tailscale })?.name).toBe("Windows");
  });

  test("falls back to what Tailscale says, then to a Mac by its kind, then to nothing", () => {
    expect(systemBrand({ kind: "vm", tailscale: tailnet("linux") })?.name).toBe(
      "Linux"
    );
    expect(
      systemBrand({ kind: "mac", tailscale: tailnet("macOS") })?.name
    ).toBe("macOS");
    expect(systemBrand({ kind: "mac", tailscale: null })?.name).toBe("macOS");
    expect(systemBrand({ kind: "vm", tailscale: null })).toBeNull();
  });

  test("is t3os before the Ubuntu under it, with a mark of its own", () => {
    const os = { id: "ubuntu", name: "Ubuntu", version: "26.04" };
    const on = { kind: "vm", tailscale: tailnet("linux") } as const;
    const t3os = systemBrand({ ...on, os: { ...os, t3os: "0.0.5" } });

    expect(t3os?.name).toBe("t3os 0.0.5");
    expect(drawnOf(t3os)).not.toBeNull();
    expect(drawnOf(t3os)?.path).not.toBe(
      drawnOf(systemBrand({ ...on, os }))?.path
    );
  });

  test("prefers what devboxd read over what Tailscale says", () => {
    expect(
      systemBrand({
        host: {
          ...HOST,
          os: { id: "debian", name: "Debian GNU/Linux", version: "12" },
        },
        kind: "vm",
        tailscale: null,
      })?.name
    ).toBe("Debian GNU/Linux 12");
  });
});

describe("where a machine runs", () => {
  test.each([
    ["DigitalOcean", "Droplet", "DigitalOcean"],
    ["Hetzner", "vServer", "Hetzner"],
    ["Google", "Google Compute Engine", "Google Cloud"],
    ["QEMU", "Standard PC (Q35 + ICH9, 2009)", "QEMU"],
    ["QEMU", "OpenStack Nova", "OpenStack"],
    ["innotek GmbH", "VirtualBox", "VirtualBox"],
    ["VMware, Inc.", "VMware Virtual Platform", "VMware"],
    ["Dell Inc.", "PowerEdge R640", "Dell"],
    ["LENOVO", "20XW", "Lenovo"],
    ["Amazon EC2", "t3.micro", "Amazon EC2"],
    ["Proxmox", "Proxmox VE", "Proxmox"],
    ["ASUSTeK COMPUTER INC.", "PN51", "ASUS"],
    ["OVHcloud", "VPS", "OVHcloud"],
  ])("%s with %s is %s", (vendor, product, name) => {
    expect(providerBrand({ product, vendor })?.name).toBe(name);
  });

  test("is the vendor's own words where the page knows none of it", () => {
    expect(providerBrand({ product: "X1", vendor: "Acme Servers" })).toEqual({
      kind: "provider",
      mark: null,
      name: "Acme Servers",
    });
  });

  test.each([
    ["Google", "Pixelbook", "Google"],
    ["HPE", "ProLiant DL360 Gen10", "HPE"],
    ["Hewlett Packard Enterprise", "Synergy 480 Gen10", "HPE"],
    ["Intelligent Systems Corp", "IS-100", "Intelligent Systems Corp"],
    ["Amazon.com, Inc.", "Kindle", "Amazon.com, Inc."],
    ["Dellingr Labs", "D1", "Dellingr Labs"],
  ])(
    "%s with %s is %s, with no mark, since the firmware does not name the brand it only starts like",
    (vendor, product, name) => {
      expect(providerBrand({ product, vendor })).toEqual({
        kind: "provider",
        mark: null,
        name,
      });
    }
  );

  test("draws HP's mark only for HP and the Hewlett-Packard it came from", () => {
    expect(
      drawnOf(providerBrand({ product: "HP EliteDesk 800 G4", vendor: "HP" }))
    ).not.toBeNull();
    expect(
      providerBrand({ product: "HP Compaq 8200", vendor: "Hewlett-Packard" })
        ?.name
    ).toBe("HP");
  });

  test.each([
    "Not Applicable",
    "Not Specified",
    "Notebook",
    "Desktop",
    "OEM",
    "O.E.M.",
    "Default string",
    "System manufacturer",
    "System Product Name",
    "To Be Filled By O.E.M.",
    "To be filled by O.E.M.",
    "Unknown",
    "None",
    "N/A",
    "0000000000",
    "   ",
    "--",
  ])("takes %p as the firmware naming no one", (filler) => {
    expect(providerBrand({ product: filler, vendor: filler })).toBeNull();
    expect(providerBrand({ product: "Droplet", vendor: filler })?.name).toBe(
      "DigitalOcean"
    );
    expect(providerBrand({ product: filler, vendor: "Dell Inc." })?.name).toBe(
      "Dell"
    );
  });

  test("is nothing where devboxd sent no maker", () => {
    expect(providerBrand({ product: null, vendor: null })).toBeNull();
    expect(providerBrand(undefined)).toBeNull();
  });
});

describe("a brand's colour", () => {
  test("is its own where it stands out from the surface in both themes", () => {
    expect(colorOf("4169E1")).toBe("#4169e1");
  });

  test("is ink in a theme where its own would vanish", () => {
    expect(colorOf("242424")).toBe("light-dark(#242424, var(--fg))");
    expect(colorOf("FFEC6E")).toBe("light-dark(var(--fg), #ffec6e)");
  });

  test("is drawn 3:1 from every ground of a theme, or in ink there, for every mark simple-icons has", () => {
    const faint = Object.values(simpleIcons)
      .filter(isIcon)
      .flatMap(({ hex, title }) => {
        const color = colorOf(hex);

        const [light = color, dark = color] =
          /^light-dark\((?<light>[^,]+), (?<dark>.+)\)$/u
            .exec(color)
            ?.slice(1) ?? [];

        return Object.entries({ dark, light }).flatMap(([theme, tone]) =>
          Object.values(theme === "dark" ? GROUNDS.dark : GROUNDS.light)
            .filter(
              (ground) =>
                tone !== "var(--fg)" && contrast(tone, ground) < LEAST_CONTRAST
            )
            .map((ground) => `${title} ${tone} on ${ground}`)
        );
      });

    expect(faint).toEqual([]);
  });

  test("draws Debian's red and Nomad's green in ink where they would be faint", () => {
    expect(colorOf("A81D33")).toBe("light-dark(#a81d33, var(--fg))");
    expect(colorOf("00CA8E")).toBe("light-dark(var(--fg), #00ca8e)");
  });

  test("is measured against the grounds the stylesheet sets", () => {
    const css = readFileSync(
      new URL("../app/globals.css", import.meta.url),
      "utf-8"
    );

    for (const ground of ["page", "surface"] as const) {
      expect(css).toContain(
        `--${ground}: light-dark(${GROUNDS.light[ground]}, ${GROUNDS.dark[ground]});`
      );
    }
  });
});
