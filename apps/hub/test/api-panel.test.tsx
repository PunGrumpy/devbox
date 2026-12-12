import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Api } from "@/components/pages";

describe("the API panel", () => {
  test("shows the one devbox command as a block, with no tab bar and no curl command that needs a login", () => {
    const html = renderToStaticMarkup(<Api />);

    expect(html).toContain("machines");
    expect(html).toContain("--json");
    expect(html).not.toContain('role="tab"');
    expect(html).not.toContain("curl");
    expect(html).not.toContain("authorization");
    expect(html.toLowerCase()).not.toContain("token");
  });
});
