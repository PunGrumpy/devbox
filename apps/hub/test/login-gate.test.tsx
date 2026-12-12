import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { SignIn } from "@/components/login";

const textOf = (html: string) =>
  html
    .split("<")
    .map((part) => part.slice(part.indexOf(">") + 1))
    .join("");

describe("the sign-in gate", () => {
  test("while it asks the hub, shows nothing under the logo", () => {
    expect(
      renderToStaticMarkup(
        <SignIn
          origin="https://hub.example.com"
          refused={null}
          way={{ signIn: "loading" }}
        />
      )
    ).toBe("");
  });

  test("on a hub that is ready, offers only Sign in with GitHub", () => {
    const html = renderToStaticMarkup(
      <SignIn
        origin="https://hub.example.com"
        refused={null}
        way={{ signIn: "ready", user: null }}
      />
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
        origin="https://hub.example.com"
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
      <SignIn
        origin="https://hub.example.com"
        refused={null}
        way={{ signIn: "not-set-up" }}
      />
    );

    expect(text).toContain("GitHub sign-in is not set up");
    expect(text).toContain("nobody can sign in");
    expect(text).not.toContain("Sign in with GitHub");
    expect(text.toLowerCase()).not.toContain("token");
  });

  test("on a hub without GitHub sign-in, shows the callback URL and the settings for this page's address", () => {
    const html = textOf(
      renderToStaticMarkup(
        <SignIn
          origin="https://hub.example.com"
          refused={null}
          way={{ signIn: "not-set-up" }}
        />
      )
    );

    expect(html).toContain("https://hub.example.com/api/auth/callback/github");
    expect(html).toContain("HUB_URL=https://hub.example.com");

    for (const name of [
      "GITHUB_CLIENT_ID",
      "GITHUB_CLIENT_SECRET",
      "HUB_GITHUB_USERS",
    ]) {
      expect(html).toContain(`${name}=`);
    }

    expect(html).toContain("gh api user --jq .id");
    expect(html).toContain("~/.config/devbox/hub/env");
    expect(html).toContain("devbox-hub.service");
    expect(html).toContain("secret of the Worker");
  });
});
