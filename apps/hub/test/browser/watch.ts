import type { Page, Request } from "playwright-core";

interface Sent {
  isOpen: boolean;
  readonly key: string;
}

const isAsked = (request: Request) => request.url().includes("/api/");

const saidIn = (request: Request) =>
  (request.postData() ?? "").replace(/"sealed":(?:"[^"]*"|\{[^}]*\})/u, "");

/** Listens to a page: what went wrong on it since it was last asked, and whether it still waits. */
export const watchPage = (page: Page) => {
  const errors: string[] = [];
  const writes = new Map<Request, Sent>();
  let reads = 0;

  const end = (request: Request) => {
    const sent = writes.get(request);

    if (sent !== undefined) {
      sent.isOpen = false;
    } else if (isAsked(request)) {
      reads -= 1;
    }
  };

  page.on("pageerror", ({ message }) => {
    errors.push(`uncaught: ${message.slice(0, 160)}`);
  });

  page.on("console", (message) => {
    const said = message.text();

    if (message.type() === "error" && !said.startsWith("Failed to load")) {
      errors.push(`console: ${said.slice(0, 160)}`);
    }
  });

  page.on("crash", () => {
    errors.push("the page crashed");
  });

  page.on("dialog", (dialog) => {
    errors.push(`browser dialog: ${dialog.type()}`);
    void dialog.dismiss();
  });

  page.on("request", (request) => {
    if (!isAsked(request)) {
      return;
    }

    if (request.method() === "GET") {
      reads += 1;

      return;
    }

    const { pathname, search } = new URL(request.url());
    const key = [request.method(), pathname, search, saidIn(request)].join(" ");

    if ([...writes.values()].some((sent) => sent.isOpen && sent.key === key)) {
      errors.push(`sent twice: ${request.method()} ${pathname}`);
    }

    writes.set(request, { isOpen: true, key });
  });

  page.on("requestfinished", end);
  page.on("requestfailed", end);

  return {
    isWaiting: () =>
      reads > 0 || [...writes.values()].some(({ isOpen }) => isOpen),
    takeErrors: () => errors.splice(0),
  };
};
