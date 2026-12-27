import { Option } from "effect";

import { peopleIn } from "../../src/hub/people.ts";
import { memorySql } from "./record.ts";

/** The people of a hub nobody was added to, and whose settings name no owner. */
export const nobody = () => peopleIn(memorySql(), Option.none());
