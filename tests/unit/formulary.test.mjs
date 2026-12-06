import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUPS, describeGroup, groupByCode, groupOfPack, matchMedicine } from "../../src/shared/formulary.js";

test("group codes and pack ids are unique", () => {
  const ids = GROUPS.flatMap((g) => [g.code, ...g.packs.map((p) => p.id)]);
  assert.equal(new Set(ids).size, ids.length);
});

test("matcher resolves common requests to one exact group", () => {
  const cases = {
    "My 4-year-old has a fever. I need children's ibuprofen syrup tonight.": "IBU-SUSP-100",
    "ibuprofen 200 mg/5 ml": "IBU-SUSP-200",
    "Is there a salbutamol inhaler anywhere in Larkfield right now?": "SALB-INH-100",
    "blue inhaler": "SALB-INH-100",
    "albuterol inhaler": "SALB-INH-100",
    "Who has amoxicillin 250 mg/5 ml suspension? I have a prescription.": "AMOX-SUSP-250",
    "paracetamol 120": "PCM-SUSP-120",
    "infant acetaminophen": "PCM-SUSP-120",
    "IBU-SUSP-100-150": "IBU-SUSP-100",
  };
  for (const [query, code] of Object.entries(cases)) {
    const r = matchMedicine(query);
    assert.equal(r.best, code, query);
    assert.equal(r.ambiguous, false, query);
  }
});

test("matcher asks when the strength or ingredient is not named, and never decides by age", () => {
  for (const query of ["paracetamol", "ibuprofen syrup", "ibuprofen syrup for my 10 year old", "fever syrup for my baby"]) {
    const r = matchMedicine(query);
    assert.equal(r.ambiguous, true, query);
    assert.ok(r.matches.length >= 2, query);
  }
});

test("matcher says so when nothing matches", () => {
  const r = matchMedicine("unicorn tears");
  assert.equal(r.matches.length, 0);
  assert.match(r.advice, /No product/);
});

test("a different strength or form of the same ingredient is listed as not interchangeable", () => {
  const d = describeGroup(groupByCode("IBU-SUSP-100"));
  assert.ok(d.not_interchangeable.some((x) => x.startsWith("IBU-SUSP-200") && /strength/.test(x)));
  const p = describeGroup(groupByCode("PCM-SUSP-120"));
  assert.ok(p.not_interchangeable.some((x) => x.startsWith("PCM-SUPP-125") && /form/.test(x)));
  assert.equal(groupOfPack("IBU-SUSP-100-150").code, "IBU-SUSP-100");
});

test("hard filters: a named ingredient, form or strength the formulary lacks is never matched to something else", () => {
  for (const query of ["ibuprofen 200mg tablets", "amoxicillin 125mg/5ml", "amoxicillin 500 mg capsules", "paracetamol suppositories 250 mg", "insulin lispro", "salbutamol nebules"]) {
    const r = matchMedicine(query);
    assert.equal(r.matches.length, 0, `${query} -> ${r.best}`);
  }
});

test("volumes and ages are not strengths", () => {
  assert.equal(matchMedicine("children's ibuprofen 200 ml bottle").best, "IBU-SUSP-100");
  assert.equal(matchMedicine("ibuprofen 200").best, "IBU-SUSP-200");
  assert.equal(matchMedicine("ibuprofen syrup for my 10 year old").ambiguous, true);
});

test("vague words and classes ask instead of picking", () => {
  assert.equal(matchMedicine("fever").ambiguous, true);
  assert.equal(matchMedicine("insulin").ambiguous, true);
  assert.equal(matchMedicine("insulin glargine pen").ambiguous, false);
});
