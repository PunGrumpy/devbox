import { describe, expect, test } from "bun:test";

import { DATASETS } from "../dev/datasets";
import { addressIn } from "./browser/steps";
import { ADDRESSES, SETUPS } from "./browser/words";

const LONG_MACHINE =
  "ci-runner-prod-eu-west-1-arm64-graviton4-ultra-large-0001.corp";

describe("the address a bot opens", () => {
  test("names the things of the dataset it opens", () => {
    expect(addressIn("worst", "projects/edge-7/shop/logs")).toBe(
      `projects/${LONG_MACHINE}/customer-onboarding-eu-west-1-st/logs`
    );
    expect(addressIn("worst", "backups/setup?machine=lab-3")).toBe(
      "backups/setup?machine=staging-db-replica-ap-southeast-1c"
    );
    expect(addressIn("worst", "databases/new?from=shop-db&dump=latest")).toBe(
      "databases/new?from=customer-onboarding-eu-west-1-db&dump=latest"
    );
  });

  test("writes a name that is no plain word as a browser does", () => {
    expect(addressIn("worst", "machines/win-1")).toBe(
      `machines/${encodeURIComponent("ห้องประชุมชั้น-3")}`
    );
  });

  test.each(DATASETS.filter((each) => each !== "worst" && each !== "yours"))(
    "stays as it is in %s",
    (dataset) => {
      for (const address of ADDRESSES) {
        expect(addressIn(dataset, address)).toBe(address);
      }
    }
  );

  test.each(SETUPS)(
    "of a setup is that of its own data: $at in $data",
    ({ at, data }) => {
      expect(addressIn(data, at)).toBe(at);
    }
  );
});
