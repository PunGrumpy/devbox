import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Logo } from "@/components/logo";
import { boxOf, markOf, WIDEST } from "@/lib/marks";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";

const CATALOG = [...AGENTS, ...APPS, ...TOOLS];

const drawn = (id: string, name: string) => {
  const markup = renderToStaticMarkup(<Logo id={id} name={name} size={14} />);

  return {
    hidden: /^<(?:svg|span) aria-hidden="true"/u.test(markup),
    letter:
      /data-monogram="(?<letter>[^"]*)"/u.exec(markup)?.groups?.letter ?? null,
    path: /<path d="(?<path>[^"]+)"/u.exec(markup)?.groups?.path ?? null,
    text: markup
      .split(/[<>]/u)
      .filter((_, i) => i % 2 === 0)
      .join(""),
  };
};

describe("logos", () => {
  test.each(CATALOG.map(({ id, name }) => [id, name]))(
    "%s is drawn with its own mark or the first letter of its name",
    (id, name) => {
      const { hidden, letter, path, text } = drawn(id, name);

      expect(hidden).toBe(true);
      expect(text).toBe("");

      if (markOf(id) === null) {
        expect(path).toBeNull();
        expect(letter?.charAt(0)).toBe(name.charAt(0).toUpperCase());
      } else {
        expect(letter).toBeNull();
        expect(path?.length ?? 0).toBeGreaterThan(20);
      }
    }
  );

  test("no two ids the catalog has no mark for share their letters", () => {
    const letters = CATALOG.flatMap(({ id, name }) => {
      const { letter } = drawn(id, name);

      return letter === null ? [] : [letter];
    });

    expect(new Set(letters).size).toBe(letters.length);
  });

  test("an app the catalog does not know is drawn with the first letter of its name", () => {
    expect(drawn("aider", "aider")).toEqual({
      hidden: true,
      letter: "A",
      path: null,
      text: "",
    });
  });

  test("a program with a blank name still gets a letter", () => {
    expect(drawn("", "  ").letter).toBe("?");
  });

  test.each(CATALOG.flatMap(({ id }) => (markOf(id) === null ? [] : [[id]])))(
    "%s keeps at least 7 of 12 pixels in each direction at the smallest size the page draws",
    (id) => {
      const { height, width } = boxOf(markOf(id)?.viewBox ?? "", 12);

      expect(Math.min(height, width)).toBeGreaterThanOrEqual(7);
      expect(width).toBeLessThanOrEqual(12 * WIDEST);
      expect(height).toBeLessThanOrEqual(12);
    }
  );
});
