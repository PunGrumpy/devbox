import { manifestText } from "@devbox/machine/dotfiles.ts";
import type { DotSet } from "@devbox/machine/dotfiles.ts";
import { Schema } from "effect";

import starship from "../../shell/starship.toml" with { type: "text" };
import zprofile from "../../shell/zprofile" with { type: "text" };
import zshenv from "../../shell/zshenv" with { type: "text" };
import zshrc from "../../shell/zshrc" with { type: "text" };
import { hexDigest } from "./digest.ts";

const textOf = Schema.decodeUnknownSync(Schema.String);

/** The id and the name of the set that comes with the hub, which no other set may have. */
export const DEVBOX_SET = "devbox";

const plain = (path: string, text: string) => ({ path, text, runs: false });

/**
 * The shell devbox gives a machine, as a set. Its `zprofile` reads the `zshenv` beside it, which a
 * set holds under the name it has in home, or the machine's own where a copy of the set has none.
 */
export const DEVBOX_DOTFILES: DotSet = {
  agents: [],
  skills: [],
  tools: [],
  files: [
    plain(".config/starship.toml", textOf(starship)),
    plain(
      ".zprofile",
      textOf(zprofile).replace(
        /^source (?<beside>"[^"]+\/)zshenv"$/mu,
        'if [[ -r $1.zshenv" ]]; then source $1.zshenv"; elif [[ -r ~/.zshenv ]]; then source ~/.zshenv; fi'
      )
    ),
    plain(".zshenv", textOf(zshenv)),
    plain(".zshrc", textOf(zshrc)),
  ],
};

const rows = DEVBOX_DOTFILES.files.map(({ path, runs, text }) => ({
  path,
  runs,
  sha256: hexDigest(text),
  bytes: Buffer.byteLength(text),
}));

/** The one version of it: the one that came with this release of the hub, whose hash tells it apart. */
export const DEVBOX_VERSION = {
  n: 1,
  hash: hexDigest(manifestText({ ...DEVBOX_DOTFILES, files: rows })),
  by: null,
  at: null,
  what: "Comes with devbox",
  files: rows.length,
  bytes: rows.reduce((sum, { bytes }) => sum + bytes, 0),
};
