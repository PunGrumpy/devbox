import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { SignIn } from "@/components/login";

describe("the sign-in gate", () => {
  test("while it asks the hub, shows nothing under the logo", () => {
    expect(
      renderToStaticMarkup(
        <SignIn refused={null} way={{ signIn: "loading" }} />
      )
    ).toBe("");
  });

  test("on a hub that is ready, offers only Sign in with GitHub", () => {
    const html = renderToStaticMarkup(
      <SignIn refused={null} way={{ signIn: "ready", user: null }} />
    );

    expect(html.match(/<button/gu)).toHaveLength(1);
    expect(html).toContain("Sign in with GitHub");
    expect(html).not.toContain("<input");
    expect(html).not.toContain('role="alert"');
    expect(html.toLowerCase()).not.toContain("token");
  });

  test("says when GitHub sent back an account the hub does not let in", () => {
    const html = renderToStaticMarkup(
      <SignIn
        refused="That GitHub account may not use this hub."
        way={{ signIn: "ready", user: null }}
      />
    );

    expect(html).toContain(
      '<p aria-live="polite" class="text-nav text-ink" role="alert">That GitHub account may not use this hub.</p>'
    );
  });

  test("on a hub without GitHub sign-in, says nobody can sign in, and offers no button that signs in", () => {
    const text = renderToStaticMarkup(
      <SignIn refused={null} way={{ signIn: "not-set-up" }} />
    );

    expect(text).toContain("GitHub sign-in is not set up");
    expect(text).toContain("nobody can sign in");
    expect(text).not.toContain("Sign in with GitHub");
    expect(text.toLowerCase()).not.toContain("token");
  });
});
