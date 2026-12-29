import { Option } from "effect";

import { dotfilesIn, NOT_SEALED } from "../../src/hub/dotfiles-store.ts";
import { databaseOver, memorySql } from "./record.ts";

export const noDotfiles = () =>
  dotfilesIn(databaseOver(memorySql()), Option.some(NOT_SEALED));
