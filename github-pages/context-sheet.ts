export const contextFields = [
  "name", "age", "gender", "height", "weight", "bmi", "demographics", "diagnoses", "visitGoals", "symptoms", "meds",
  "allergies", "pastMedicalHistory", "pastSurgicalHistory", "familyHistory", "socialHistory", "sleepQuestionnaire",
  "ess", "plato", "providers", "orders", "previousNote", "additional",
] as const;
export type ContextField = (typeof contextFields)[number];
export type ContextSection = { field: ContextField; label: string; value: string };
type PdfMeasurements = Partial<Record<ContextField, string>>;

function parseBirthDate(value: string) {
  const match = /^(?:(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})[/. -](\d{1,2})[/. -](\d{4}|\d{2}))$/.exec(value.trim());
  if (!match) return undefined;
  const today = new Date();
  let year = Number(match[1] || match[6]);
  const month = Number(match[2] || match[4]);
  const day = Number(match[3] || match[5]);
  if (!match[1] && match[6].length === 2) year += year <= today.getFullYear() % 100 ? 2000 : 1900;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return undefined;
  let age = today.getFullYear() - year;
  if (today.getMonth() < month - 1 || (today.getMonth() === month - 1 && today.getDate() < day)) age -= 1;
  return age >= 0 && age <= 130 ? { time: date.getTime(), age: String(age) } : undefined;
}

function formatImportedWeight(value: string | undefined) {
  const match = value?.match(/^(\d{1,4}(?:\.\d+)?)\s*(kg|kgs|kilograms|lb|lbs|pounds)?$/i);
  const amount = Number(match?.[1]);
  if (!match || !Number.isFinite(amount) || amount <= 0) return value;
  const round = (number: number) => String(Math.round(number * 10) / 10);
  return /^k/i.test(match[2] ?? "") ? `${round(amount / 0.45359237)} lbs (${round(amount)} kg)` : `${round(amount)} lbs (${round(amount * 0.45359237)} kg)`;
}

/** Summary order. Every field here also has a dot phrase. */
const fieldLabels: [ContextField, string][] = [
  ["name", "Name"], ["age", "Age"], ["gender", "Gender"], ["height", "Height"], ["weight", "Weight"], ["bmi", "BMI"],
  ["demographics", "Demographics"], ["diagnoses", "Active diagnoses"], ["visitGoals", "Visit goals"], ["symptoms", "Recent symptoms"],
  ["meds", "Medications"], ["allergies", "Allergies"], ["pastMedicalHistory", "Past medical history"],
  ["pastSurgicalHistory", "Past surgical history"], ["familyHistory", "Family history"], ["socialHistory", "Social history"],
  ["sleepQuestionnaire", "Sleep questionnaire"], ["ess", "Epworth Sleepiness Scale"], ["plato", "PLATO"],
  ["providers", "Providers"], ["orders", "Active orders"], ["previousNote", "Previous note"], ["additional", "Additional information"],
];
/** Fields a new patient note relies on. A blank one is reported instead of passing unnoticed. */
const expected: ContextField[] = ["height", "weight", "meds", "allergies", "pastMedicalHistory", "pastSurgicalHistory", "familyHistory", "socialHistory", "sleepQuestionnaire", "ess"];

type Item = { name: string; details: [string, string][] };
type Entry = { item: Item } | { pair: [string, string] } | { line: string };
type Group = { section: string; label: string; value?: string; entries: Entry[] };

const knownSections = /^(?:demographics|active diagnoses|previous notes?|onboarding forms?|active orders)$/i;
// The sheet prints form-level answers directly after a group, with nothing marking where the group ends.
const formAnswers = new Set([
  "unit", "bothered by weight", "discuss weight", "allergic to medications", "marital status", "average bedtime",
  "average rise time", "average hours slept", "average minutes to doze", "number of awakenings", "takes naps",
  "nap duration minutes", "naps per week", "epworth score", "sleep quality", "plato score", "bmi",
]);
const sleepAnswers = new Set(["average bedtime", "average rise time", "average hours slept", "average minutes to doze", "number of awakenings", "takes naps", "nap duration minutes", "naps per week"]);
const essRatings: Record<string, number> = { none: 0, slight: 1, moderate: 2, high: 3 };

const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
const blank = (value: string | undefined) => !value || /^(?:n\/?a|not applicable)\.?$/i.test(value.trim());

/** "Bothered By Weight" and "drowsyDay" become sentence-case labels. Acronyms keep their capitals. */
function readable(text: string) {
  const words = text.replace(/([a-z])([A-Z])/g, "$1 $2").trim().split(/\s+/);
  return words.map((word, index) => /^[A-Z0-9]{2,}$/.test(word) ? word
    : index === 0 ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : word.toLowerCase()).join(" ");
}

function itemText(item: Item, omit: string[] = []) {
  const description = item.details.find(([key]) => /^description$/i.test(key))?.[1];
  const extras = item.details
    .filter(([key, value]) => !/^description$/i.test(key) && !omit.includes(key.toLowerCase()) && !blank(value))
    .map(([key, value]) => `${readable(key)}: ${value}`);
  let text = blank(item.name) ? "" : item.name;
  if (!blank(description)) text = text ? `${text}: ${description}` : description!;
  if (extras.length) text = text ? `${text} (${extras.join("; ")})` : extras.join("; ");
  return text;
}

function readGroups(text: string) {
  const marked = /^\s*(?:#{1,6}\s|\*\*)/m.test(text);
  const groups: Group[] = [];
  let section = "";
  let group: Group | null = null;
  let item: Item | null = null;
  const open = (label: string, value?: string) => {
    const next: Group = { section, label, value, entries: [] };
    groups.push(next);
    item = null;
    return next;
  };
  for (const raw of text.replace(/\r\n?/g, "\n").replace(/ /g, " ").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const heading = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    if (heading && heading[1].length <= 2 || !marked && knownSections.test(line)) {
      section = (heading ? heading[2] : line).trim();
      group = open("");
      continue;
    }
    if (heading) {
      group ??= open("");
      group.entries.push({ line: heading[2].trim() });
      item = null;
      continue;
    }
    const bold = /^\*\*(.+?)\*\*\s*(.*)$/.exec(line);
    if (bold) {
      const value = bold[2].replace(/^:\s*/, "").trim();
      const next = open(bold[1].replace(/:\s*$/, "").trim(), value || undefined);
      group = value ? null : next;
      continue;
    }
    const bullet = /^[-•*]\s+(.*)$/.exec(line);
    if (bullet) {
      group ??= open("");
      const named = /^Name\s*:\s*(.*)$/i.exec(bullet[1]);
      const next: Item = { name: (named ? named[1] : bullet[1]).trim(), details: [] };
      group.entries.push({ item: next });
      item = named ? next : null;
      continue;
    }
    const pair = /^([A-Za-z][^:]{0,60}):\s*(.*)$/.exec(line);
    if (pair) {
      const key = pair[1].trim();
      const value = pair[2].trim();
      if (!marked && !value) { group = open(key); continue; }
      if (formAnswers.has(normalize(key)) || /^(?:has|is)\s/i.test(key)) {
        open(key, value);
        group = null;
        continue;
      }
      if (item) item.details.push([key, value]);
      else {
        group ??= open("");
        group.entries.push({ pair: [key, value] });
      }
      continue;
    }
    group ??= open("");
    group.entries.push({ line });
    item = null;
  }
  return groups;
}

export function parseContextSheet(text: string) {
  const fields: PdfMeasurements = {};
  const collected = new Map<ContextField, string[]>();
  const add = (field: ContextField, ...lines: (string | undefined)[]) => {
    const kept = lines.filter((line): line is string => !blank(line));
    if (kept.length) collected.set(field, [...(collected.get(field) ?? []), ...kept]);
  };
  const pairsOf = (group: Group) => group.entries.flatMap(entry => "pair" in entry ? [entry.pair] : []);
  const itemsOf = (group: Group) => group.entries.flatMap(entry => "item" in entry ? [entry.item] : []);
  const valueOf = (group: Group, ...keys: string[]) => {
    const found = pairsOf(group).find(([key]) => keys.includes(key.toLowerCase()))?.[1];
    return blank(found) ? undefined : found!.trim();
  };
  const contentOf = (group: Group, omit: string[] = []) => [
    ...(blank(group.value) ? [] : [group.value!]),
    ...group.entries.map(entry => "item" in entry ? itemText(entry.item, omit)
      : "pair" in entry ? (blank(entry.pair[1]) || omit.includes(entry.pair[0].toLowerCase()) ? "" : `${readable(entry.pair[0])}: ${entry.pair[1]}`)
      : blank(entry.line) ? "" : entry.line).filter(Boolean),
  ];
  // The sheet prints N/A for a section the patient left empty. The note then says so instead of keeping a placeholder.
  const reportedBlank = new Set<ContextField>();
  const addOrBlank = (field: ContextField, group: Group) => {
    const content = contentOf(group);
    if (content.length) add(field, ...content);
    else reportedBlank.add(field);
  };
  const answer = (group: Group) => contentOf(group).map(line => line.replace(/^Response: /, "")).join("; ");

  let allergic: string | undefined;
  let heightInches: number | undefined;
  let weightPounds: number | undefined;
  let essScore: string | undefined;
  let birthTime: number | undefined;
  const providerFlags = new Map<string, string>();
  const providerDetails = new Map<string, string>();
  const demographic = (key: string, value: string) => {
    if (blank(value)) return;
    const name = normalize(key);
    if (name === "name" || name === "patient name") fields.name ??= value;
    else if (name === "dob" || name === "date of birth") {
      const birth = parseBirthDate(value);
      if (birth) { birthTime = birth.time; fields.age = birth.age; }
    } else if (name === "age") fields.age ??= value;
    else if (name === "gender" || name === "sex") fields.gender = value.toLowerCase();
    add("demographics", `${readable(key)}: ${value}`);
  };

  for (const group of readGroups(text)) {
    const section = normalize(group.section);
    const key = normalize(group.label) || section;
    if (section === "demographics" || !section && /^(?:(?:patient )?name|dob|date of birth|age|gender|sex)$/.test(key)) {
      if (group.label && group.value) demographic(group.label, group.value);
      for (const [name, value] of pairsOf(group)) demographic(name, value);
      add("demographics", ...group.entries.flatMap(entry => "line" in entry ? [entry.line] : "item" in entry ? [itemText(entry.item)] : []));
      continue;
    }
    switch (key) {
      case "active diagnoses": case "diagnoses": add("diagnoses", ...contentOf(group)); break;
      case "previous note": case "previous notes": add("previousNote", ...contentOf(group)); break;
      case "active orders": case "orders": add("orders", ...contentOf(group)); break;
      case "visit goals": add("visitGoals", ...contentOf(group)); break;
      case "recent symptoms": case "symptoms": add("symptoms", ...contentOf(group)); break;
      case "unit": break;
      case "height": {
        const feet = valueOf(group, "feet"), inches = valueOf(group, "inches"), centimeters = valueOf(group, "cm");
        if (feet && Number(feet) > 0) {
          fields.height = `${feet} ft ${inches ?? "0"} in`;
          heightInches = Number(feet) * 12 + Number(inches ?? 0);
        } else if (centimeters && Number(centimeters) > 0) {
          fields.height = `${centimeters} cm`;
          heightInches = Number(centimeters) / 2.54;
        } else if (inches && Number(inches) > 0) {
          fields.height = `${inches} in`;
          heightInches = Number(inches);
        } else if (!blank(group.value)) fields.height = group.value;
        break;
      }
      case "weight": {
        const pounds = valueOf(group, "pounds", "lbs", "lb"), kilograms = valueOf(group, "kg", "kilograms");
        if (pounds && Number(pounds) > 0) {
          fields.weight = formatImportedWeight(`${pounds} lbs`);
          weightPounds = Number(pounds);
        } else if (kilograms && Number(kilograms) > 0) {
          fields.weight = formatImportedWeight(`${kilograms} kg`);
          weightPounds = Number(kilograms) / 0.45359237;
        } else if (!blank(group.value)) fields.weight = formatImportedWeight(group.value);
        break;
      }
      case "bmi": if (!blank(group.value)) fields.bmi = group.value; break;
      case "allergic to medications": allergic = blank(group.value) ? undefined : group.value; break;
      case "medication allergies": case "drug allergies": case "allergies": add("allergies", ...contentOf(group)); break;
      case "active medications": case "current medications": case "medications": addOrBlank("meds", group); break;
      case "has primary care provider": case "has referring provider":
        if (!blank(group.value)) providerFlags.set(key.slice(4), group.value!);
        break;
      case "primary care provider": case "referring provider": {
        const named = ["provider name", "name", "credentials", "practicing city", "city"];
        const main = [valueOf(group, "provider name", "name"), valueOf(group, "credentials")].filter(Boolean).join(", ");
        const city = valueOf(group, "practicing city", "city");
        const detail = [main + (city ? (main ? ` (${city})` : city) : ""), ...contentOf(group, named)].filter(Boolean).join("; ");
        if (detail) providerDetails.set(key, detail);
        break;
      }
      case "has pace maker": case "has pacemaker": add("additional", blank(group.value) ? undefined : `Pacemaker: ${group.value}`); break;
      case "general medical problems": case "past medical history": add("pastMedicalHistory", ...contentOf(group)); break;
      case "past surgical history": add("pastSurgicalHistory", ...contentOf(group)); break;
      case "specific medical problems":
        for (const entry of group.entries) {
          if (!("item" in entry)) continue;
          const type = entry.item.details.find(([name]) => /^type$/i.test(name))?.[1] ?? "";
          add(/surg/i.test(type) ? "pastSurgicalHistory" : "pastMedicalHistory", itemText(entry.item, /surg|medical/i.test(type) ? ["type"] : []));
        }
        add("pastMedicalHistory", ...group.entries.flatMap(entry => "item" in entry ? [] : contentOf({ ...group, value: undefined, entries: [entry] })));
        break;
      case "family medical conditions": case "family history": addOrBlank("familyHistory", group); break;
      case "marital status": add("socialHistory", blank(group.value) ? undefined : `Marital status: ${group.value}`); break;
      case "social statuses": case "social history":
        add("socialHistory", ...contentOf(group).map(line => line.charAt(0).toUpperCase() + line.slice(1)));
        break;
      case "sleep behaviors": case "sleep behaviours": {
        const behaviors = contentOf(group);
        if (behaviors.length) add("sleepQuestionnaire", `Sleep behaviors: ${behaviors.join("; ")}`);
        break;
      }
      case "personal sleep history": {
        const reported = itemsOf(group).map(entry => /^[a-z]+[A-Z]/.test(entry.name) ? readable(entry.name) : itemText(entry)).filter(Boolean);
        if (reported.length) add("sleepQuestionnaire", `Sleep history: ${reported.join("; ")}`);
        add("sleepQuestionnaire", ...group.entries.flatMap(entry => "item" in entry ? [] : contentOf({ ...group, value: undefined, entries: [entry] })));
        break;
      }
      case "bad sleep": case "past sleep study": case "is on pap": case "drowsiness accident": {
        const reply = answer(group);
        if (reply) add("sleepQuestionnaire", `${key === "is on pap" ? "On PAP" : readable(group.label)}: ${reply}`);
        break;
      }
      case "epworth sleepiness scale": case "epworth sleepiness scale (ess)": case "ess":
        add("ess", blank(group.value) ? undefined : group.value, ...pairsOf(group).filter(([, value]) => !blank(value)).map(([name, value]) => {
          const rating = essRatings[value.toLowerCase()];
          return `${readable(name)}: ${value}${rating === undefined ? "" : ` (${rating})`}`;
        }));
        break;
      case "epworth score": essScore = blank(group.value) ? undefined : group.value; break;
      case "plato daytime": case "plato nighttime": {
        const answers = contentOf(group);
        if (answers.length) add("plato", `${key === "plato daytime" ? "Daytime" : "Nighttime"} — ${answers.join("; ")}`);
        break;
      }
      case "sleep quality": add("plato", blank(group.value) ? undefined : `Sleep quality: ${group.value}`); break;
      case "plato score": add("plato", blank(group.value) ? undefined : `PLATO score: ${group.value}`); break;
      default: {
        if (sleepAnswers.has(key)) { add("sleepQuestionnaire", blank(group.value) ? undefined : `${readable(group.label)}: ${group.value}`); break; }
        // Nothing is discarded: unfamiliar answers and sections stay available under .additional.
        const content = contentOf(group);
        if (!content.length) break;
        const heading = group.label || (section === "onboarding forms" ? "" : group.section);
        if (!heading) add("additional", ...content);
        else if (group.label && !group.entries.length) add("additional", `${readable(heading)}: ${content.join("; ")}`);
        else add("additional", `${readable(heading)} — ${content.join("; ")}`);
      }
    }
  }

  if (!fields.name?.trim()) throw new Error("Patient name not found. Paste the whole context sheet, starting at Demographics.");
  if (!collected.has("allergies") && allergic) {
    add("allergies", /^no$/i.test(allergic) ? "No medication allergies reported" : /^yes$/i.test(allergic) ? "Medication allergies reported; none listed" : `Allergic to medications: ${allergic}`);
  }
  for (const field of reportedBlank) if (!collected.has(field)) add(field, "None reported");
  if (essScore) add("ess", `Total score: ${essScore}`);
  for (const kind of ["primary care provider", "referring provider"]) {
    const flag = providerFlags.get(kind);
    const detail = providerDetails.get(kind) ?? (flag ? (/^no$/i.test(flag) ? "None reported" : flag) : undefined);
    if (detail) add("providers", `${readable(kind)}: ${detail}`);
  }
  let bmiCalculated = false;
  if (!fields.bmi && heightInches && weightPounds && heightInches >= 20 && heightInches <= 100) {
    fields.bmi = String(Math.round((703 * weightPounds) / (heightInches * heightInches) * 10) / 10);
    bmiCalculated = true;
  }
  for (const [field, lines] of collected) fields[field] = lines.join("\n");

  const sections: ContextSection[] = [];
  for (const [field, label] of fieldLabels) {
    const value = fields[field];
    if (value) sections.push({ field, label: field === "bmi" && bmiCalculated ? "BMI (calculated)" : label, value });
  }
  const missing = fieldLabels.filter(([field]) => expected.includes(field) && !fields[field]).map(([, label]) => label);
  return { fields, sections, missing, birthTime };
}
