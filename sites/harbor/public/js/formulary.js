// The shared product list of the Larkfield demo: product groups, the packs in each group,
// and a matcher that turns a visitor's words into groups. A product group is one active
// ingredient in one strength and one form. Packs inside a group are interchangeable; packs
// in two groups are never interchangeable, even with the same ingredient, because the dose
// per millilitre or per tablet differs. This mirrors how pharmacies substitute in practice:
// a pharmacist may swap the brand or pack, not the strength or the form.
//
// All names are generic (INN) names. The codes are fictional demo codes, standing in for a
// national product code such as an NDC, a PZN or a GTIN.

/**
 * The product groups of the demo formulary.
 */
export const GROUPS = [
  {
    code: "IBU-SUSP-100",
    audience: "child",
    name: "Ibuprofen 100 mg/5 ml oral suspension",
    ingredient: "ibuprofen",
    strength: "100 mg/5 ml",
    form: "oral suspension (syrup)",
    rx: false,
    note: "The children's strength. The pack leaflet gives the age range and dose by weight.",
    aliases: ["children's ibuprofen", "kids ibuprofen", "ibuprofen syrup", "ibuprofen suspension", "ibuprofen for children", "infant ibuprofen", "fever syrup ibuprofen", "ibuprofen liquid", "baby ibuprofen", "ibuprofen 100"],
    packs: [
      {id: "IBU-SUSP-100-100", label: "100 ml bottle, orange flavour, with dosing syringe"},
      {id: "IBU-SUSP-100-150", label: "150 ml bottle, strawberry flavour, with dosing syringe"},
    ],
  },
  {
    code: "IBU-SUSP-200",
    audience: "older",
    name: "Ibuprofen 200 mg/5 ml oral suspension",
    ingredient: "ibuprofen",
    strength: "200 mg/5 ml",
    form: "oral suspension (syrup)",
    rx: false,
    note: "Double strength, for older children. Not a swap for the 100 mg/5 ml syrup: the same volume holds twice the dose.",
    aliases: ["ibuprofen 200", "double strength ibuprofen", "ibuprofen forte syrup", "ibuprofen syrup 200", "ibuprofen suspension 200", "ibuprofen syrup for older children"],
    packs: [
      {id: "IBU-SUSP-200-100", label: "100 ml bottle, orange flavour, with dosing syringe"},
    ],
  },
  {
    code: "PCM-SUSP-120",
    audience: "child",
    name: "Paracetamol 120 mg/5 ml oral suspension",
    ingredient: "paracetamol (acetaminophen)",
    strength: "120 mg/5 ml",
    form: "oral suspension (syrup)",
    rx: false,
    note: "The infant strength. Paracetamol is called acetaminophen in the US.",
    aliases: ["children's paracetamol", "kids paracetamol", "infant paracetamol", "paracetamol syrup", "paracetamol suspension", "children's acetaminophen", "infant acetaminophen", "acetaminophen syrup", "acetaminophen liquid", "fever syrup paracetamol", "paracetamol 120"],
    packs: [
      {id: "PCM-SUSP-120-100", label: "100 ml bottle, strawberry flavour, sugar free"},
    ],
  },
  {
    code: "PCM-SUSP-250",
    audience: "older",
    name: "Paracetamol 250 mg/5 ml oral suspension",
    ingredient: "paracetamol (acetaminophen)",
    strength: "250 mg/5 ml",
    form: "oral suspension (syrup)",
    rx: false,
    note: "The six-plus strength. Not a swap for the 120 mg/5 ml syrup.",
    aliases: ["paracetamol 250", "six plus paracetamol", "6+ paracetamol", "paracetamol syrup for older children", "acetaminophen 250"],
    packs: [
      {id: "PCM-SUSP-250-100", label: "100 ml bottle, sugar free"},
    ],
  },
  {
    code: "PCM-SUPP-125",
    audience: "child",
    name: "Paracetamol 125 mg suppositories",
    ingredient: "paracetamol (acetaminophen)",
    strength: "125 mg",
    form: "suppository",
    rx: false,
    note: "For a child who cannot keep a syrup down. A different form, so not a swap for a syrup without asking the pharmacist.",
    aliases: ["paracetamol suppositories", "fever suppositories", "acetaminophen suppositories", "paracetamol suppository 125"],
    packs: [
      {id: "PCM-SUPP-125-10", label: "10 suppositories"},
    ],
  },
  {
    code: "AMOX-SUSP-250",
    name: "Amoxicillin 250 mg/5 ml powder for oral suspension",
    ingredient: "amoxicillin",
    strength: "250 mg/5 ml",
    form: "powder for oral suspension",
    rx: true,
    note: "Prescription only. The pharmacy needs the prescription at pickup.",
    aliases: ["amoxicillin", "amoxicillin syrup", "amoxicillin suspension", "antibiotic syrup", "amoxicillin for children", "amoxil"],
    packs: [
      {id: "AMOX-SUSP-250-100", label: "100 ml after mixing"},
    ],
  },
  {
    code: "SALB-INH-100",
    name: "Salbutamol 100 micrograms per dose inhaler",
    ingredient: "salbutamol (albuterol)",
    strength: "100 micrograms per dose",
    form: "pressurised inhaler, 200 doses",
    rx: true,
    note: "Prescription only. Salbutamol is called albuterol in the US.",
    aliases: ["salbutamol", "albuterol", "blue inhaler", "reliever inhaler", "asthma inhaler", "salbutamol inhaler", "albuterol inhaler"],
    packs: [
      {id: "SALB-INH-100-200", label: "1 inhaler, 200 doses"},
    ],
  },
  {
    code: "CET-TAB-10",
    name: "Cetirizine 10 mg tablets",
    ingredient: "cetirizine",
    strength: "10 mg",
    form: "film-coated tablet",
    rx: false,
    note: "Antihistamine for hay fever and itching.",
    aliases: ["cetirizine", "hay fever tablets", "allergy tablets", "antihistamine", "cetirizine tablets"],
    packs: [
      {id: "CET-TAB-10-30", label: "30 tablets"},
    ],
  },
  {
    code: "ORS-SACHET",
    name: "Oral rehydration salts, sachets",
    ingredient: "glucose and electrolytes",
    strength: "1 sachet per 200 ml water",
    form: "powder sachet",
    rx: false,
    note: "For fluid loss from diarrhoea or vomiting.",
    aliases: ["oral rehydration salts", "rehydration sachets", "electrolyte sachets", "ors", "dehydration", "rehydration"],
    packs: [
      {id: "ORS-SACHET-10", label: "10 sachets, blackcurrant"},
    ],
  },
  {
    code: "INS-GLAR-100",
    name: "Insulin glargine 100 units/ml pre-filled pen",
    ingredient: "insulin glargine",
    strength: "100 units/ml",
    form: "pre-filled pen, 3 ml",
    rx: true,
    note: "Prescription only. Kept refrigerated by the pharmacy.",
    aliases: ["insulin glargine", "long acting insulin", "basal insulin", "insulin pen", "glargine"],
    packs: [
      {id: "INS-GLAR-100-5", label: "5 pens of 3 ml"},
    ],
  },
];

/**
 * Words that carry no meaning for matching.
 */
const STOP_WORDS = new Set(["a", "an", "the", "for", "of", "my", "i", "need", "want", "some", "any", "please", "is", "there", "in", "stock", "do", "you", "have", "find", "me", "get", "buy", "and", "or", "to", "with", "tonight", "today", "now", "where", "can", "who", "has", "it", "medicine", "bottle", "pack"]);

/**
 * Lower-case words of a text, with simple plural and possessive endings removed.
 *
 * :param text: Any text.
 * :return: The list of words.
 */
export function words(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[’']s\b/g, "")
    .replace(/(\d)\s*(mg|ml|mcg)/g, "$1 $2")
    .split(/[^a-z0-9+]+/)
    .filter((w) => w && !STOP_WORDS.has(w))
    .map((w) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}

/**
 * The numbers a text names, such as 100 in "100mg/5ml".
 *
 * :param text: Any text.
 * :return: The set of numbers as strings, leaving out the 5 of "per 5 ml".
 */
function numbersIn(text) {
  const found = new Set(String(text || "").toLowerCase().replace(/\/\s*5\s*ml/g, "").match(/\d+/g) || []);
  return found;
}

/**
 * Look up one group by its code.
 *
 * :param code: A group code, such as "IBU-SUSP-100".
 * :return: The group, or undefined.
 */
export function groupByCode(code) {
  const wanted = String(code || "").trim().toUpperCase();
  return GROUPS.find((g) => g.code === wanted);
}

/**
 * Look up the group a pack belongs to.
 *
 * :param packId: A pack id, such as "IBU-SUSP-100-150".
 * :return: The group, or undefined.
 */
export function groupOfPack(packId) {
  return GROUPS.find((g) => g.packs.some((p) => p.id === packId));
}

/**
 * Every group and pack code, for schema enums.
 *
 * :return: The list of group codes.
 */
export function groupCodes() {
  return GROUPS.map((g) => g.code);
}

/**
 * Score how well a visitor's words fit one group.
 *
 * :param group: The group.
 * :param queryWords: The words of the query.
 * :param queryNumbers: The numbers the query names.
 * :return: A score; 0 means no match.
 */
function scoreGroup(group, queryWords, queryNumbers) {
  if (!queryWords.length) {
    return 0;
  }
  const own = new Set(words(`${group.name} ${group.ingredient} ${group.form} ${group.code}`));
  let best = 0;
  for (const alias of group.aliases) {
    const aliasWords = words(alias);
    const hits = aliasWords.filter((w) => queryWords.includes(w)).length;
    best = Math.max(best, hits / aliasWords.length + hits * 0.25);
  }
  const ownHits = queryWords.filter((w) => own.has(w) && !/^\d+$/.test(w)).length;
  let score = best + ownHits * 0.5;
  if (score === 0) {
    return 0;
  }
  // A strength the visitor names decides between groups of one ingredient.
  const groupNumbers = numbersIn(group.strength);
  for (const n of queryNumbers) {
    if (groupNumbers.has(n)) {
      score += 2;
    } else if (Number(n) >= 50) {
      score -= 1.5;
    }
  }
  // "children", "kids", "infant" or "baby" point to the children's strength of a syrup,
  // and "older", "teen" or "6+" to the higher one.
  const older = queryWords.some((w) => ["older", "teen", "teenager", "6+", "twelve", "adult"].includes(w));
  const young = queryWords.some((w) => ["children", "child", "kid", "infant", "baby", "toddler"].includes(w));
  if (group.audience === "older" && older) {
    score += 1;
  } else if (group.audience === "child" && young && !older) {
    score += 1;
  }
  return Math.max(score, 0);
}

/**
 * Describe a group for an agent: what it is, the packs that may be swapped, and the groups
 * of the same ingredient that may not.
 *
 * :param group: The group.
 * :return: Plain JSON.
 */
export function describeGroup(group) {
  const related = GROUPS.filter((g) => g !== group && g.ingredient === group.ingredient);
  return {
    code: group.code,
    name: group.name,
    ingredient: group.ingredient,
    strength: group.strength,
    form: group.form,
    prescription: group.rx ? "prescription only" : "over the counter",
    note: group.note,
    interchangeable_packs: group.packs.map((p) => `${p.id}: ${p.label}`),
    not_interchangeable: related.map((g) => `${g.code} (${g.name}): different ${g.form === group.form ? "strength" : "form"}, ask a pharmacist`),
  };
}

/**
 * Match a visitor's words to product groups.
 *
 * :param query: The visitor's words, such as "kids ibuprofen syrup".
 * :return: {matches, ambiguous, advice}. matches holds up to three groups, best first.
 *   ambiguous is true when two groups of one ingredient score the same, so the visitor
 *   must say which strength or form they need.
 */
export function matchMedicine(query) {
  // An exact product code decides on its own.
  const code = (String(query || "").toUpperCase().match(/\b[A-Z]{2,5}-[A-Z]{3,6}-\d{2,3}\b/) || [])[0];
  const exact = code && (groupByCode(code) || groupOfPack(code));
  if (exact) {
    return {query: String(query || ""), matches: [describeGroup(exact)], best: exact.code, ambiguous: false, advice: `Exact code: ${exact.code}. Only packs listed as interchangeable may be swapped.`};
  }
  const queryWords = words(query);
  const queryNumbers = numbersIn(query);
  const scored = GROUPS
    .map((g) => ({group: g, score: scoreGroup(g, queryWords, queryNumbers)}))
    .filter((s) => s.score >= 0.75)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  if (!scored.length) {
    return {
      query: String(query || ""),
      matches: [],
      ambiguous: false,
      advice: "No product in the Larkfield formulary matches these words. Ask for the medicine's name as printed on the pack or prescription.",
    };
  }
  const top = scored[0];
  // Ambiguous when another group scores about as well: a strength, form or ingredient the
  // visitor did not name decides, so they must say which one is on their pack.
  const tied = scored.filter((s) => top.score - s.score < 0.5);
  const ambiguous = tied.length > 1;
  return {
    query: String(query || ""),
    matches: scored.map((s) => describeGroup(s.group)),
    best: top.group.code,
    ambiguous,
    advice: ambiguous
      ? `More than one product fits (${tied.map((t) => t.group.code).join(", ")}). Ask the visitor which one is on their pack or prescription.`
      : `Best match: ${top.group.code}. Only packs listed as interchangeable may be swapped.`,
  };
}
