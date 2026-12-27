import { describe, expect, test } from "bun:test";

import {
  addressProblem,
  freeName,
  hearsText,
  leftUnheard,
  nameProblem,
  removalQuestion,
  serviceAt,
  settingsKinds,
} from "@/lib/notice-places";

import { brokenPlace, placeOf } from "./support/places";

describe("the service at an address", () => {
  test.each([
    ["hooks.slack.com", "slack"],
    ["discord.com", "discord"],
    ["discordapp.com", "discord"],
    ["ntfy.sh", "ntfy"],
    ["ntfy.example.com", "webhook"],
    ["discord.com.example.com", "webhook"],
  ] as const)("%s is %s", (host, service) => {
    expect(serviceAt(host)).toBe(service);
  });

  test("any web address will do for Other webhook", () => {
    expect(
      addressProblem("https://discord.com/api/webhooks/1", "webhook")
    ).toBeNull();
    expect(
      addressProblem("http://hooks.example.com:8080/x", "webhook")
    ).toBeNull();
    expect(addressProblem("ftp://hooks.example.com", "webhook")).not.toBeNull();
  });
});

describe("a place's name", () => {
  test("is one no other place has, whatever its case", () => {
    const others = [{ name: "Slack" }, { name: "slack 2" }];

    expect(freeName("Slack", others)).toBe("Slack 3");
    expect(freeName("ntfy", others)).toBe("ntfy");
    expect(nameProblem("SLACK", others)).not.toBeNull();
    expect(nameProblem("Slack 3", others)).toBeNull();
    expect(nameProblem("", others)).not.toBeNull();
    expect(nameProblem("x".repeat(61), others)).not.toBeNull();
    expect(nameProblem("x".repeat(60), others)).toBeNull();
    expect(nameProblem("\u0000Phone", others)).not.toBeNull();
  });

  test("is no address, which would show its secret to everyone", () => {
    expect(nameProblem("https://ntfy.sh/made-up", [])).toContain("no address");
    expect(nameProblem("hooks.slack.com/services/T0", [])).not.toBeNull();
    expect(nameProblem("HTTPS:ntfy.sh", [])).not.toBeNull();
    expect(nameProblem("https:u:p@ntfy.sh", [])).not.toBeNull();
    expect(nameProblem("https:", [])).not.toBeNull();
    expect(nameProblem("http: my box", [])).not.toBeNull();
    expect(nameProblem("Phone: nights", [])).toBeNull();
  });
});

describe("what reaches nobody once a place is gone", () => {
  test("a broken place hears nothing, so it does not count as another", () => {
    const place = placeOf("1");
    const broken = brokenPlace("2", "Slack did not answer.");

    expect(leftUnheard(place, [place, broken], [])).toEqual([
      "machines",
      "projects",
    ]);
    expect(leftUnheard(place, [place, placeOf("3")], [])).toEqual([]);
  });

  test("the hub's own webhook hears everything, Rex terminals only when it is set to", () => {
    const place = placeOf("1", { kinds: ["machines", "programs"] });

    expect(
      leftUnheard(place, [place], settingsKinds({ programs: false }))
    ).toEqual(["programs"]);
    expect(
      leftUnheard(place, [place], settingsKinds({ programs: true }))
    ).toEqual([]);
  });

  test("claims nothing about a webhook the hub did not tell of", () => {
    expect(removalQuestion(placeOf("1"), ["machines"], false)).toBe(
      "Remove Team chat? Unless the hub's own settings name a webhook, notices about machines then reach nobody."
    );
  });

  test("does not say that others hear all when the place hears of things this page does not know", () => {
    const place = placeOf("1", { newerKinds: ["certificates"] });

    expect(removalQuestion(place, [], true)).toBe("Remove Team chat?");
    expect(removalQuestion(placeOf("1"), [], true)).toContain("still hear all");
    expect(hearsText([])).toBe("Reload this page to see what it hears about.");
  });
});
