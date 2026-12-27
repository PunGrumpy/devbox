import { Option } from "effect";

import { noticePlacesIn, PLAIN } from "../../src/hub/notice-places.ts";
import { memorySql } from "./record.ts";

export const noNoticePlaces = () =>
  noticePlacesIn(memorySql(), Option.some(PLAIN));
