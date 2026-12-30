import { cutForGood } from "./cut";
import { uneven } from "./line";
import { wrongWithSide } from "./side";
import { followFocus, unasked } from "./unasked";

/** Something on the screen to press or type in, and the name that finds it again. */
export interface Target {
  /** Whether it is a main action, drawn filled. */
  readonly isMain: boolean;
  /** Whether it is on the page itself, and not in the sidebar or the top bar. */
  readonly isNear: boolean;
  /** Whether it is a row of the sidebar's list. */
  readonly isRow: boolean;
  readonly key: string;
  readonly kind: "field" | "press";
}

/** What one look at the page sees. */
export interface Look {
  readonly busy: readonly string[];
  /** What is wrong with the page as it stands. */
  readonly faults: readonly string[];
  /** Where focus is, or null when it is on nothing. */
  readonly focus: string | null;
  /** Whether focus is in something that opened over the page. */
  readonly isOver: boolean;
  readonly place: string;
  readonly targets: readonly Target[];
}

interface Shown {
  readonly about: string;
  readonly element: Element;
  readonly key: string;
  readonly name: string;
}

const PRESSED =
  "a[href], button, [role=button], [role=menuitem], [role=menuitemradio], [role=option], [role=radio], [role=switch], [role=tab], summary";

const FIELDS = "input:not([type=hidden]), select, textarea";

const TYPED = "input:not([type=checkbox], [type=radio], [type=file]), textarea";

const POPUPS = "[role=dialog], [role=menu], [role=listbox], dialog";
const QUESTIONS = "[role=dialog], dialog";
const TIPS = "[role=tooltip]";
const MAIN = ".bg-fg";
const BUSY = "[aria-busy=true]";
const UNREAD = "script, style, template, noscript";
const TOO_SMALL = 3;
const FEWEST_LETTERS = 10;

const LEAK =
  /.{0,30}(?:\bundefined\b|(?<!\/)\bnull\b|\bNaN\b|\[object|Invalid Date|\bInfinity\b).{0,20}/u;

let shown: readonly Shown[] = [];

const plain = (text: string) =>
  text.replaceAll(/\d+/gu, "0").replaceAll(/\s+/gu, " ").trim().slice(0, 70);

const isShown = (element: Element) => {
  const { height, width } = element.getBoundingClientRect();

  return (
    height > TOO_SMALL &&
    width > TOO_SMALL &&
    element.closest("[inert], [aria-hidden=true]") === null &&
    element.checkVisibility({
      contentVisibilityAuto: true,
      visibilityProperty: true,
    })
  );
};

const labelsOf = (element: Element) =>
  element instanceof HTMLInputElement ||
  element instanceof HTMLTextAreaElement ||
  element instanceof HTMLSelectElement
    ? [...(element.labels ?? [])].map(({ textContent }) => textContent)
    : [];

const nameOf = (element: Element) => {
  const by = (element.getAttribute("aria-labelledby") ?? "")
    .split(" ")
    .map((id) => document.querySelector(`[id="${id}"]`)?.textContent ?? "");

  return (
    [
      by.join(" "),
      element.getAttribute("aria-label") ?? "",
      labelsOf(element).join(" "),
      element.matches(FIELDS) ? "" : element.textContent,
      element.getAttribute("title") ?? "",
    ]
      .map((name) => name.trim())
      .find((name) => name !== "") ?? ""
  );
};

const roleOf = (element: Element) =>
  element.getAttribute("role") ?? element.tagName.toLowerCase();

const aboutOf = (element: Element) =>
  `${roleOf(element)} ${plain(nameOf(element))}`;

followFocus(aboutOf);

const isLeaving = (element: Element) =>
  element instanceof HTMLAnchorElement &&
  (element.origin !== location.origin || element.target === "_blank");

const takeStock = () => {
  const times = new Map<string, number>();

  return [...document.querySelectorAll(`${PRESSED}, ${FIELDS}`)].flatMap(
    (element) => {
      if (!isShown(element)) {
        return [];
      }

      const about = aboutOf(element);
      const before = times.get(about) ?? 0;

      times.set(about, before + 1);

      return [
        {
          about,
          element,
          key: before === 0 ? about : `${about} #${before}`,
          name: nameOf(element),
        } satisfies Shown,
      ];
    }
  );
};

const nameless = () =>
  shown.flatMap(({ about, element, name }) =>
    name === ""
      ? [`no name: ${about}in ${plain(element.parentElement?.outerHTML ?? "")}`]
      : []
  );

const sideways = () => {
  const { clientWidth, scrollWidth } = document.documentElement;

  if (scrollWidth <= clientWidth + 1) {
    return [];
  }

  const widest = [...document.querySelectorAll("body *")].findLast(
    (element) => {
      const { left, width } = element.getBoundingClientRect();

      return (
        isShown(element) &&
        left + Math.max(element.scrollWidth, width) > clientWidth + 1
      );
    }
  );

  return [
    `sideways scroll: ${widest === undefined ? "nothing seen" : aboutOf(widest)}`,
  ];
};

const PHONE_LIST_PX = 640;
const NAME_PX = 48;

const isShownAtAll = (cell: Element) => {
  const said = document.createRange();

  said.selectNodeContents(cell);

  return said.getBoundingClientRect().width > 0;
};

const isSqueezed = (cell: Element) =>
  [...cell.querySelectorAll(":not([data-part])")].some(
    (part) =>
      part.clientWidth > 0 &&
      part.clientWidth < NAME_PX &&
      part.scrollWidth > part.clientWidth &&
      getComputedStyle(part).textOverflow === "ellipsis"
  );

const cutRows = () =>
  [...document.querySelectorAll("table.flush-table")].flatMap((table) => {
    const box = table.parentElement;

    if (
      box === null ||
      box.clientWidth === 0 ||
      box.clientWidth >= PHONE_LIST_PX
    ) {
      return [];
    }

    const about = plain(table.getAttribute("aria-label") ?? "");

    const isCut = [...table.querySelectorAll("tr:has(> [data-narrow])")].some(
      (row) =>
        row.checkVisibility() &&
        ["name", "state", "fact"].some((place) => {
          const cell = row.querySelector(`[data-narrow=${place}]`);

          return (
            cell === null ||
            !isShownAtAll(cell) ||
            (place === "name" && isSqueezed(cell))
          );
        })
    );

    return [
      ...(box.scrollWidth > box.clientWidth + 1
        ? [`a list scrolls sideways on a phone: ${about}`]
        : []),
      ...(isCut ? [`a row hides its name, state or fact: ${about}`] : []),
    ];
  });

const LINE_PARTS = [".line-name", ".line-words"];

const cutLines = () =>
  [...document.querySelectorAll<HTMLElement>("[data-line] > .line")].flatMap(
    (line) => {
      const isCut =
        line.checkVisibility() &&
        (line.scrollWidth > line.clientWidth + 1 ||
          LINE_PARTS.some((at) => {
            const part = line.querySelector(at);

            return part === null || !isShownAtAll(part) || isSqueezed(part);
          }));

      return isCut
        ? [`a row hides its name or how it stands: ${aboutOf(line)}`]
        : [];
    }
  );

const coveredHeads = () => {
  const bar = document.querySelector(".list-bar")?.getBoundingClientRect();

  return bar === undefined
    ? []
    : [...document.querySelectorAll(".line-head")].flatMap((head) => {
        const { height, top } = head.getBoundingClientRect();

        const { bottom = 0 } =
          head.parentElement?.getBoundingClientRect() ?? {};

        return top < bar.bottom - 1 && bottom > bar.bottom + height
          ? [`the bar over a list covers the head of a group: ${aboutOf(head)}`]
          : [];
      });
};

const spilled = () =>
  [...document.querySelectorAll("[popover][data-open]")].flatMap((popup) =>
    popup.scrollWidth > popup.clientWidth + 1 &&
    getComputedStyle(popup).overflowX === "visible"
      ? [`text out of its popup: ${aboutOf(popup)}`]
      : []
  );

const NARROWEST_CUT = 120;

const endless = () =>
  [
    ...document.querySelectorAll("[data-clipped]:not([data-end]) > .kept"),
  ].flatMap((kept) =>
    kept.scrollWidth > kept.clientWidth &&
    kept.clientWidth > NARROWEST_CUT &&
    /^[\w./-]+$/u.test(kept.textContent)
      ? [`name cut at its end: ${aboutOf(kept)}`]
      : []
  );

const cutText = () =>
  cutForGood().map(
    (element) => `cut with no way to read it: ${plain(element.textContent)}`
  );

const readable = () =>
  [...document.body.querySelectorAll("*")]
    .flatMap((element) =>
      element.matches(UNREAD) || !element.checkVisibility()
        ? []
        : [...element.childNodes].flatMap((node) =>
            node instanceof Text ? [node.data.trim()] : []
          )
    )
    .join("\n")
    .trim();

const unreadable = () => {
  const words = readable();

  const leak = LEAK.exec(
    [words, document.title, ...shown.map(({ name }) => name)].join("\n")
  );

  return [
    ...(document.querySelector("main") === null || words.length < FEWEST_LETTERS
      ? ["blank page"]
      : []),
    ...(leak === null ? [] : [`leaked word: ${plain(leak[0])}`]),
  ];
};

const middleOf = (element: Element) => {
  const { height, left, top, width } = element.getBoundingClientRect();

  return { x: left + width / 2, y: top + height / 2 };
};

const isCovered = (element: Element) => {
  const { bottom, top } = element.getBoundingClientRect();

  if (top < 0 || bottom > window.innerHeight) {
    return false;
  }

  const { x, y } = middleOf(element);
  const over = document.elementFromPoint(x, y);

  return (
    over !== null &&
    over.closest(TIPS) === null &&
    !element.contains(over) &&
    !over.contains(element)
  );
};

const unevenLines = () =>
  uneven(
    shown.flatMap(({ element }) => (isCovered(element) ? [] : [element]))
  ).map(
    ([one, other]) =>
      `two heights on a line: ${aboutOf(one)} and ${aboutOf(other)}`
  );

const isCoveredInView = (element: Element) => {
  if (!isCovered(element)) {
    return false;
  }

  const { scrollX, scrollY } = window;

  element.scrollIntoView({ behavior: "instant", block: "center" });

  const isStill = isCovered(element);

  window.scrollTo({ behavior: "instant", left: scrollX, top: scrollY });

  return isStill;
};

const covered = () =>
  document.querySelector(`${POPUPS}[open]`) === null
    ? shown.flatMap(({ about, element }) =>
        element.matches(MAIN) && isCoveredInView(element)
          ? [`covered main action: ${about}`]
          : []
      )
    : [];

const seenWhole = new WeakMap<Element, string>();

const viewOf = () =>
  [window.scrollY, window.innerWidth, window.innerHeight].join(" ");

const offScreen = () =>
  [...document.querySelectorAll(QUESTIONS)].flatMap((element) => {
    const { bottom, height, top } = element.getBoundingClientRect();

    if (!isShown(element)) {
      return [];
    }

    if (top >= -1 && bottom <= window.innerHeight + 1) {
      seenWhole.set(element, viewOf());

      return [];
    }

    const before = seenWhole.get(element);
    const isLeftBehind = before !== undefined && before !== viewOf();

    return isLeftBehind && height <= window.innerHeight
      ? []
      : [`off the screen: ${aboutOf(element)}`];
  });

const WIDE_LIST_PX = 1100;

const STANDINGS = new Set(["Certificate", "Outcome", "State"]);

const standingsOutOfView = () =>
  [...document.querySelectorAll("table.flush-table thead th")].flatMap(
    (head) => {
      const label = head.textContent.trim();
      const box = head.closest(".scroll-fade-x");

      if (
        box === null ||
        box.clientWidth < WIDE_LIST_PX ||
        !STANDINGS.has(label)
      ) {
        return [];
      }

      const past =
        head.getBoundingClientRect().right -
        box.getBoundingClientRect().right +
        box.scrollLeft;

      return past > 1 ? [`a wide list cuts its ${label}`] : [];
    }
  );

const focused = () =>
  document.activeElement === document.body ? null : document.activeElement;

const lostIn = (element: Element | null) =>
  element !== null &&
  (element.closest("[inert]") !== null ||
    !element.checkVisibility({ visibilityProperty: true }))
    ? [`focus on what is not shown: ${aboutOf(element)}`]
    : [];

const CORNERS = [
  [0.5, 0.5],
  [0.15, 0.2],
  [0.85, 0.2],
  [0.15, 0.8],
  [0.85, 0.8],
] as const;

const drawnFor = (element: Element) => {
  const { height, width } = element.getBoundingClientRect();

  const isUnseen = height < TOO_SMALL && width < TOO_SMALL;

  return (
    element.closest("label") ??
    (isUnseen ? (element.parentElement ?? element) : element)
  );
};

let tall = 0;
let tallAtFocus = 0;

const onTall = new ResizeObserver(() => {
  tall = document.documentElement.scrollHeight;
});

document.addEventListener("DOMContentLoaded", () => {
  onTall.observe(document.body);
});

document.addEventListener("focusin", () => {
  tallAtFocus = tall;
});

const isPushedOut = ({ bottom, top }: DOMRectReadOnly) =>
  (bottom <= 0 || top >= window.innerHeight) &&
  document.documentElement.scrollHeight !== tallAtFocus;

/**
 * What the keyboard is at and a person cannot see any of, since something else is over it. What the
 * hub says a moment later may make the page longer and push that out of the window, and the next key
 * brings it back.
 */
export const hiddenFocus = () => {
  const element = focused();

  if (
    element?.matches(":focus-visible") !== true ||
    getComputedStyle(element).pointerEvents === "none"
  ) {
    return null;
  }

  const drawn = drawnFor(element);
  const box = drawn.getBoundingClientRect();

  if (isPushedOut(box)) {
    return null;
  }

  const left = Math.max(box.left, 0);
  const top = Math.max(box.top, 0);
  const width = Math.min(box.right, window.innerWidth) - left;
  const height = Math.min(box.bottom, window.innerHeight) - top;

  const isHidden = CORNERS.every(([across, down]) => {
    const at = document.elementFromPoint(
      left + width * across,
      top + height * down
    );

    return at === null || !(drawn.contains(at) || at.contains(drawn));
  });

  return isHidden ? `focus under something: ${aboutOf(element)}` : null;
};

/**
 * Looks at the page. The same words name the same fault in two runs, so numbers are left out of
 * them.
 */
export const look = () => {
  shown = takeStock();

  const focus = focused();
  const heading = plain(document.querySelector("h1")?.textContent ?? "");

  return {
    busy: shown.flatMap(({ about, element }) =>
      element.matches(BUSY) ? [about] : []
    ),
    faults: [
      ...nameless(),
      ...sideways(),
      ...cutLines(),
      ...cutRows(),
      ...coveredHeads(),
      ...spilled(),
      ...endless(),
      ...cutText(),
      ...unevenLines(),
      ...unreadable(),
      ...covered(),
      ...offScreen(),
      ...standingsOutOfView(),
      ...lostIn(focus),
      ...unasked(),
      ...wrongWithSide(),
    ],
    focus: focus === null ? null : aboutOf(focus),
    isOver: focus !== null && focus.closest(POPUPS) !== null,
    place: `${location.hash} | ${document.title} | ${heading}`,
    targets: shown.flatMap(({ element, key }) =>
      element.matches(":disabled, [aria-disabled=true]") || isLeaving(element)
        ? []
        : [
            {
              key,
              isMain: element.matches(MAIN),
              isNear: element.closest(`main, ${POPUPS}`) !== null,
              isRow: element.matches(".side-list a"),
              kind: element.matches(TYPED) ? "field" : "press",
            } satisfies Target,
          ]
    ),
  } satisfies Look;
};

const seen = (key: string) =>
  shown.find((each) => each.key === key && each.element.isConnected)?.element;

const isOpen = (element: Element) => {
  const { x, y } = middleOf(element);
  const at = document.elementFromPoint(x, y);

  return (
    at !== null &&
    (element.contains(at) || at.closest("label")?.control === element)
  );
};

/** Brings a target into view and says where to press it, or null when it is gone or covered. */
export const pointAt = (key: string) => {
  const element = seen(key);

  if (element === undefined) {
    return null;
  }

  if (!isOpen(element)) {
    element.scrollIntoView({ behavior: "instant", block: "center" });
  }

  return isOpen(element) ? middleOf(element) : null;
};

const CLEAR = "rgba(0, 0, 0, 0)";

/** The rows of the sidebar's list that are drawn with a fill. */
export const litRows = () =>
  shown.flatMap(({ element, key }) =>
    element.matches(".side-list:not([inert]) a") &&
    getComputedStyle(element).backgroundColor !== CLEAR
      ? [key]
      : []
  );

/** Pastes as a browser does, and says whether the page left the text for the field to take. */
export const paste = (text: string) => {
  const clipboardData = new DataTransfer();

  clipboardData.setData("text/plain", text);

  return (
    document.activeElement?.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      })
    ) ?? true
  );
};

const NO_FRAME_MS = 200;

/**
 * Waits until the page has drawn what it holds: a cut name gets its end back in the frame it is
 * first drawn in, so a look before that frame sees what no person does. A tab at the back draws no
 * frames.
 */
export const painted = async () => {
  const { promise, resolve } = Promise.withResolvers<null>();

  requestAnimationFrame(() => {
    setTimeout(resolve, 0, null);
  });
  setTimeout(resolve, NO_FRAME_MS, null);
  await promise;
};

/** Whether the page has loaded what it shows at its address. */
export const isReady = () =>
  document.querySelector("main") !== null &&
  document.querySelector(`main [inert], main${BUSY}`) === null;

/** Whether nothing on the page says that it waits. */
export const isFree = () => document.querySelector(BUSY) === null;

/**
 * Whether the target of that name has focus once it is pressed, or had it: a browser drops focus
 * to the page when the press disables what has it.
 */
export const holds = (key: string) => {
  const element = seen(key);

  return (
    element !== undefined &&
    (focused() ?? (element.matches(":disabled") ? element : null)) === element
  );
};
