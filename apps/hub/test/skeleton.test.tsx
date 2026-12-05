import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { HubSkeleton } from "@/components/skeleton";

describe("the page before the hub has answered", () => {
  test("is marked busy, and says in one sentence what it waits for", () => {
    const html = renderToStaticMarkup(<HubSkeleton />);

    expect(html).toContain('aria-busy="true"');
    expect(html).toContain(
      '<output class="sr-only">Asking the hub for its machines.</output>'
    );
  });

  test("its grey blocks are hidden from a screen reader, and nothing in it takes focus", () => {
    const html = renderToStaticMarkup(<HubSkeleton />);
    const blocks = html.split('class="skeleton').length - 1;

    expect(blocks).toBeGreaterThan(0);
    expect(html.split('aria-hidden="true" class="skeleton').length - 1).toBe(
      blocks
    );
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<a ");
  });
});
