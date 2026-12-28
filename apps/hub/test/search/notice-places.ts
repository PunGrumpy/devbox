import { z } from "zod";

import { hearsText } from "@/lib/notice-places";
import type { NoticePlace } from "@/lib/notice-places";

import type { Random } from "../../../../packages/cli/test/search/search";
import { placeOf } from "../support/places";
import type { ModelHub } from "./page/model-hub";
import { pageSearch } from "./page/page";
import type { Seen } from "./page/page";
import {
  answer,
  hubIs,
  press,
  roleIs,
  somebody,
  type,
  wait,
} from "./page/steps";

const SLACK = "#/integrations/slack";
const NTFY = "#/integrations/ntfy";
const ADDRESS = "https://hooks.slack.com/services/T0/B0/made-up";

const changeFirst =
  (over: Partial<ReturnType<typeof placeOf>>) => (hub: ModelHub) => {
    const [first, ...rest] = hub.held().places;

    if (first !== undefined) {
      hub.change({ places: [{ ...first, ...over }, ...rest] });
    }
  };

const SOMEBODY = {
  adds: (hub: ModelHub) => {
    const { places } = hub.held();
    const id = `${1 + Math.max(0, ...places.map((each) => Number(each.id)))}`;

    hub.change({
      places: [...places, placeOf(id, { name: `Another team ${id}` })],
    });
  },
  "breaks one": (hub: ModelHub) => {
    changeFirst({
      last: {
        at: new Date(Date.now() + 1).toISOString(),
        trouble: "It is gone.",
      },
    })(hub);
  },
  "changes what one hears": changeFirst({ kinds: ["backups"] }),
  "removes one": (hub: ModelHub) => {
    hub.change({ places: hub.held().places.slice(1) });
  },
  renames: changeFirst({ name: "Renamed" }),
  "sets the key": (hub: ModelHub) => {
    hub.setKey(true);
  },
  "takes the key": (hub: ModelHub) => {
    hub.setKey(false);
  },
  "tests arrive": (hub: ModelHub) => {
    hub.setWorks(true);
  },
  "tests fail": (hub: ModelHub) => {
    hub.setWorks(false);
  },
} satisfies Record<string, (hub: ModelHub) => void>;

const BUTTONS = [
  "Add another",
  "Cancel",
  "Change On call",
  "Change Team chat",
  "Check again",
  "Machines",
  "Remove",
  "Remove On call",
  "Remove Team chat",
  "Save",
  "Send a test and save",
  "Send a test to On call",
  "Send a test to Team chat",
  "Try again",
] as const;

const plans = (random: Random) => [
  [
    press("Add another"),
    type("Webhook address", ADDRESS),
    type("Name", "Ours"),
    somebody("takes the key"),
    press("Send a test and save"),
    somebody("sets the key"),
    press("Check again"),
  ],
  [press("Change Team chat"), type("Name", "Ours"), press("Save")],
  [
    press("Change Team chat"),
    press("Machines"),
    somebody(
      random.pick([
        "adds",
        "breaks one",
        "changes what one hears",
        "removes one",
        "renames",
      ])
    ),
    wait(16),
    press("Save"),
  ],
  [
    hubIs("slow"),
    press("Send a test to Team chat"),
    answer(0),
    somebody("tests fail"),
    press("Send a test to Team chat"),
    answer(1),
  ],
  [
    hubIs("slow"),
    press("Send a test to Team chat"),
    roleIs("viewer"),
    press("Send a test to On call"),
    answer(1),
    answer(0),
  ],
  [press("Remove Team chat"), press("Remove")],
];

const rows = () =>
  [...document.querySelectorAll("li")].filter(
    (each) => each.querySelector("form") === null
  );

const wrongPlaces = ({ hash, hub }: Seen) => {
  if (hash !== SLACK && hash !== NTFY) {
    return null;
  }

  const slack = hub.held().places.filter(({ service }) => service === "slack");
  const own = hash === SLACK ? slack : [];

  const shown = rows().filter(({ textContent }) =>
    textContent.includes("added by")
  );

  const forms = document.querySelectorAll("li form").length;

  if (shown.length + forms !== own.length) {
    return "the page lists other places than the hub has";
  }

  const isRight = shown.every(({ textContent }) =>
    own.some(
      ({ kinds, last, name }) =>
        textContent.startsWith(name) &&
        textContent.includes(hearsText(kinds)) &&
        !(last?.trouble !== null && textContent.includes("The test arrived."))
    )
  );

  return isRight ? null : "a place is shown as other than the hub has it";
};

const toldPlaces = z.object({ places: z.array(z.custom<NoticePlace>()) });
const change = z.object({ kinds: z.array(z.string()), name: z.string() });

const without = (kinds: readonly string[]) =>
  kinds
    .filter((kind) => kind !== "machines")
    .toSorted()
    .join(" ");

const undone = ({ sent, told, typed }: Seen) => {
  const list = toldPlaces.parse(
    JSON.parse(told.get("/api/notice-places") ?? '{"places":[]}')
  );

  return sent.some(({ body, method, path }) => {
    const place = list.places.find(({ id }) => path.endsWith(`/${id}`));

    if (method !== "PUT" || place === undefined) {
      return false;
    }

    const { kinds, name } = change.parse(body);

    return (
      without(kinds) !== without(place.kinds) ||
      (name !== place.name && name !== typed.get("Name"))
    );
  })
    ? "a change of one thing undoes what another owner changed"
    : null;
};

/**
 * The page of one notice service, with a person who adds, changes, tests and removes places while
 * another owner does too, the hub's key comes and goes, and answers are late, lost or refused.
 */
export const noticePlaces = pageSearch({
  doings: {
    plans,
    buttons: BUTTONS,
    labels: ["Name", "New address", "Webhook address"],
    places: [SLACK, NTFY, "#/"],
    start: SLACK,
    texts: ["Ours", "", ADDRESS, `${ADDRESS}-gone`],
  },
  always: undone,
  atRest: wrongPlaces,
  drops: /Signed out|is no longer on this hub|Removed /u,
  hides: /This hub has no key/u,
  keepsRefusals: /Cancel/u,
  somebody: SOMEBODY,
});
