// Every group code and pack id of the demo formulary, for the actions' schema enums.
import { GROUPS } from "./formulary.js";

/**
 * Every group code and pack id.
 *
 * :return: The list.
 */
export function productCodes() {
  return GROUPS.flatMap((g) => [g.code, ...g.packs.map((p) => p.id)]);
}
