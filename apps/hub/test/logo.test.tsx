import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Logo } from "@/components/logo";
import { markOf } from "@/lib/marks";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";

const CATALOG = [...AGENTS, ...APPS, ...TOOLS];

const drawn = (id: string, name: string) => {
  const markup = renderToStaticMarkup(<Logo id={id} name={name} />);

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
        expect(letter).toBe(name.charAt(0).toUpperCase());
      } else {
        expect(letter).toBeNull();
        expect(path?.length ?? 0).toBeGreaterThan(20);
      }
    }
  );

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
});
