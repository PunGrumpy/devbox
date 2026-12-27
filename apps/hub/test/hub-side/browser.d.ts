/** What the page's code here names of a browser. The hub's own code compiles with Bun's types alone. */
declare const window: {
  readonly history: {
    readonly state: null;
    readonly replaceState: (state: null, unused: string, to: URL) => void;
  };
  readonly location: { readonly href: string };
};

/** Bun's own type of a copy is undici's, which lacks what Bun adds to the headers. */
interface Response {
  readonly clone: () => Response;
}
