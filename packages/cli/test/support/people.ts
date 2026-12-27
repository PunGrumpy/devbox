import { Option } from "effect";

import { peopleIn } from "../../src/hub/people.ts";
import { memorySql } from "./record.ts";

export const nobody = () => peopleIn(memorySql(), Option.none(), new Set());
