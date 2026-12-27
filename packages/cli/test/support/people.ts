import { Option } from "effect";

import { peopleIn } from "../../src/hub/people.ts";
import { databaseOver, memorySql } from "./record.ts";

export const nobody = () =>
  peopleIn(databaseOver(memorySql()), Option.none(), new Set());
