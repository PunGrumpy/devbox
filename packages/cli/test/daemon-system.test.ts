import { describe, expect, test } from "bun:test";

import { inventoryReader } from "@devbox/daemon/host/inventory.ts";

import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { writeRoot } from "./support/proc.ts";
import { runWith } from "./support/run.ts";

const DEBIAN = [
  'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"',
  'NAME="Debian GNU/Linux"',
  'VERSION_ID="12"',
  "ID=debian",
  "",
].join("\n");

const UBUNTU = [
  "# This file is written by base-files",
  'PRETTY_NAME="Ubuntu 24.04.1 LTS"',
  "NAME='Ubuntu'",
  'VERSION_ID="24.04"',
  'VERSION="24.04.1 LTS (Noble \\"Numbat\\")"',
  "ID=ubuntu",
  "ID_LIKE=debian",
  "",
].join("\n");

const ARCH = [
  'NAME="Arch Linux"',
  'PRETTY_NAME="Arch Linux"',
  "ID=arch",
  "BUILD_ID=rolling",
  "",
].join("\n");

const inventoryOf = async (m: FakeMachine) => {
  const { value } = await runWith(m, inventoryReader());

  return value;
};

const withFiles = (files: Readonly<Record<string, string>>) => {
  const m = makeMachine();

  for (const [file, text] of Object.entries(files)) {
    writeRoot(m, file, text);
  }

  return m;
};

const DMI = "sys/class/dmi/id";

describe("devboxd's operating system", () => {
  test("is the ID, NAME and VERSION_ID os-release gives, quoted or not", async () => {
    const [debian, ubuntu] = await Promise.all([
      inventoryOf(withFiles({ "etc/os-release": DEBIAN })),
      inventoryOf(withFiles({ "etc/os-release": UBUNTU })),
    ]);

    expect([debian.os, ubuntu.os]).toEqual([
      { id: "debian", name: "Debian GNU/Linux", version: "12" },
      { id: "ubuntu", name: "Ubuntu", version: "24.04" },
    ]);
  });

  test("has no version on a distribution whose os-release gives none", async () => {
    const { os } = await inventoryOf(withFiles({ "etc/os-release": ARCH }));

    expect(os).toEqual({ id: "arch", name: "Arch Linux", version: null });
  });

  test("is read from /usr/lib/os-release where /etc has none, and absent where neither is there", async () => {
    const [fallback, none] = await Promise.all([
      inventoryOf(withFiles({ "usr/lib/os-release": DEBIAN })),
      inventoryOf(makeMachine()),
    ]);

    expect(fallback.os?.id).toBe("debian");
    expect(none).not.toHaveProperty("os");
  });
});

describe("devboxd's hardware", () => {
  test("is the vendor and product the firmware names, trimmed", async () => {
    const { hardware } = await inventoryOf(
      withFiles({
        [`${DMI}/sys_vendor`]: "DigitalOcean\n",
        [`${DMI}/product_name`]: "Droplet  \n",
      })
    );

    expect(hardware).toEqual({ vendor: "DigitalOcean", product: "Droplet" });
  });

  test("is null for the one the firmware does not name, and absent where it names neither", async () => {
    const [vendorOnly, blank, none] = await Promise.all([
      inventoryOf(withFiles({ [`${DMI}/sys_vendor`]: "Hetzner\n" })),
      inventoryOf(
        withFiles({
          [`${DMI}/sys_vendor`]: " \n",
          [`${DMI}/product_name`]: "\n",
        })
      ),
      inventoryOf(makeMachine()),
    ]);

    expect(vendorOnly.hardware).toEqual({ vendor: "Hetzner", product: null });
    expect(blank).not.toHaveProperty("hardware");
    expect(none).not.toHaveProperty("hardware");
  });

  test("is cut to 64 characters of each", async () => {
    const long = `Amazon EC2 ${"m".repeat(100)}`;

    const { hardware } = await inventoryOf(
      withFiles({
        [`${DMI}/sys_vendor`]: "Amazon EC2\n",
        [`${DMI}/product_name`]: `${long}\n`,
      })
    );

    expect(hardware).toEqual({
      vendor: "Amazon EC2",
      product: long.slice(0, 64),
    });
  });
});
