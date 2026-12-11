export const contextFields = [
  "name", "age", "gender", "height", "weight", "bmi", "demographics", "diagnoses", "visitGoals", "symptoms", "meds",
  "allergies", "pastMedicalHistory", "pastSurgicalHistory", "familyHistory", "socialHistory", "sleepQuestionnaire",
  "ess", "plato", "hst", "cpap", "providers", "orders", "previousNote", "additional",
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
  ["hst", "Home sleep test"], ["cpap", "PAP compliance"],
  ["providers", "Providers"], ["orders", "Active orders"], ["previousNote", "Previous note"], ["additional", "Additional information"],
];
/** Fields a new patient note relies on. A blank one is reported instead of passing unnoticed. */
const expected: ContextField[] = ["height", "weight", "meds", "allergies", "pastMedicalHistory", "pastSurgicalHistory", "familyHistory", "socialHistory", "sleepQuestionnaire", "ess"];

type Item = { name: string; details: [string, string][] };
type Entry = { item: Item } | { pair: [string, string] } | { line: string };
/** `form` numbers the forms in print order. Answers that belong together, such as Epworth ratings and their total, are taken from one form. */
type Group = { section: string; label: string; value?: string; entries: Entry[]; form: number; order: number };

const knownSections = /^(?:demographics|active diagnoses|active medications|previous notes?|prior sleep stud(?:y|ies)|compliance|hst data report|follow[- ]?up forms?|onboarding forms?|active orders)$/i;
/** Sections kept as written text. Their lines are never read as form answers. */
const rawSections: Record<string, "notes" | "studies" | "compliance" | "hstData"> = {
  "previous note": "notes", "previous notes": "notes", "prior sleep study": "studies", "prior sleep studies": "studies",
  compliance: "compliance", "hst data report": "hstData",
};
const isOnboarding = (section: string) => /^onboarding forms?$/i.test(section.trim());
const isFormSection = (section: string) => /^(?:onboarding|follow[- ]?up) forms?$/i.test(section.trim());
// The sheet prints form-level answers directly after a group, with nothing marking where the group ends.
const formAnswers = new Set([
  "unit", "bothered by weight", "discuss weight", "allergic to medications", "marital status", "average bedtime",
  "average rise time", "average hours slept", "average minutes to doze", "number of awakenings", "takes naps",
  "nap duration minutes", "naps per week", "epworth score", "sleep quality", "plato score", "bmi", "sleep status", "pap nightly use",
]);
/** Different wordings of one question. The newest answer wins whichever wording each form uses. */
const sameQuestion: Record<string, string> = {
  "current medications": "active medications", medications: "active medications", "drug allergies": "medication allergies", allergies: "medication allergies",
  "epworth sleepiness scale (ess)": "epworth sleepiness scale", ess: "epworth sleepiness scale", "past medical history": "general medical problems",
  "family history": "family medical conditions", "social history": "social statuses", "sleep behaviours": "sleep behaviors", symptoms: "recent symptoms",
  "has pacemaker": "has pace maker", diagnoses: "active diagnoses", orders: "active orders",
};
const sleepAnswers = new Set(["average bedtime", "average rise time", "average hours slept", "average minutes to doze", "number of awakenings", "takes naps", "nap duration minutes", "naps per week"]);
/** Answers the form names after a database column. The note words them as a person would. */
const sleepAnswerText: Record<string, (value: string) => string> = {
  "average minutes to doze": value => `Average time to fall asleep: ${value}${/^\d+(?:\.\d+)?$/.test(value) ? " minutes" : ""}`,
  "nap duration minutes": value => `Nap duration: ${value}${/^\d+(?:\.\d+)?$/.test(value) ? " minutes" : ""}`,
};
/** Personal sleep history options the form prints by their internal names. */
const sleepHistoryItems: Record<string, string> = { drowsyday: "Drowsy during the day" };
/** A list entry that only says the patient has none, such as "- Name: None" with no description. */
const noneItem = (item: Item) =>
  /^(?:none|no)$/i.test(item.name.trim()) && item.details.every(([, value]) => blank(value));
const essRatings: Record<string, number> = { none: 0, slight: 1, moderate: 2, high: 3 };

const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
const blank = (value: string | undefined) => !value || /^(?:n\/?a|not applicable)\.?$/i.test(value.trim());

/** "Bothered By Weight" and "drowsyDay" become sentence-case labels. Acronyms keep their capitals. */
function readable(text: string) {
  const words = text.replace(/([a-z])([A-Z])/g, "$1 $2").trim().split(/\s+/);
  return words.map((word, index) => /^[A-Z0-9]{2,}$/.test(word) ? word
    : index === 0 ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : word.toLowerCase()).join(" ");
}

/** Social status options the intake form prints by their internal names. Unknown options are kept as written. */
const socialStatuses: Record<string, string> = {
  caffeinate: "Caffeine use", caffeine: "Caffeine use", alcohol: "Alcohol use", tobacco: "Tobacco use", smoke: "Tobacco use", smoking: "Tobacco use",
  vape: "Vaping", vaping: "Vaping", marijuana: "Marijuana use", cannabis: "Marijuana use", drugs: "Recreational drug use", "recreational drugs": "Recreational drug use",
  "substance abuse treatment": "History of substance abuse treatment",
};
const socialStatusText = (name: string) => socialStatuses[normalize(readable(name))] ?? name;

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

function readGroups(text: string, marked: boolean) {
  const groups: Group[] = [];
  let section = "";
  let group: Group | null = null;
  let item: Item | null = null;
  let medications: Group | null = null;
  // "open": inside a medication's Prescriptions block. "blank": that block said N/A, so the next line belongs to the next medication.
  let prescribing: "" | "open" | "blank" = "";
  let form = 0;
  let labels = new Set<string>();
  const open = (label: string, value?: string) => {
    // A question printed a second time in one section starts the next form, for example an earlier follow-up visit.
    const key = normalize(label);
    if (key && labels.has(key)) { form += 1; labels = new Set(); }
    if (key) labels.add(key);
    const next: Group = { section, label, value, entries: [], form, order: groups.length };
    groups.push(next);
    item = null;
    return next;
  };
  /** A group heading. Returns false when the heading only continues the medication list. */
  const openLabel = (label: string, value?: string) => {
    if (medications && /^prescriptions$/i.test(label)) {
      // Each medication on a form is followed by its own Prescriptions block. Its content is kept apart from the medication.
      const list: Group = medications;
      group = groups.find(other => other.form === list.form && other.section === list.section && /^prescriptions$/i.test(other.label)) ?? open(label);
      if (value) group.entries.push({ line: value });
      item = null;
      prescribing = blank(value) && value ? "blank" : "open";
      return;
    }
    const next = open(label, value);
    medications = /^(?:(?:active|current) )?medications$/i.test(label) ? next : null;
    prescribing = "";
    group = value ? null : next;
  };
  for (const raw of text.replace(/\r\n?/g, "\n").replace(/ /g, " ").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const heading = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    if (heading && heading[1].length <= 2 || !marked && knownSections.test(line)) {
      section = (heading ? heading[2] : line).trim();
      form += 1;
      labels = new Set();
      group = open("");
      medications = null;
      prescribing = "";
      continue;
    }
    if (prescribing && medications) {
      if (/^[-•*]\s+is custom option\b/i.test(line) || prescribing === "blank" && /^(?:status|name|strength|frequency)\s*:/i.test(line)) {
        group = medications; item = null; prescribing = "";
      } else if (blank(line)) { prescribing = "blank"; continue; }
      // Anything else after an empty Prescriptions block is a new answer, not part of the last medication.
      else if (prescribing === "blank") { group = null; item = null; medications = null; prescribing = ""; }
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
      const label = bold[1].replace(/:\s*$/, "").trim();
      openLabel(label, value || undefined);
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
      if (!marked && !value) { openLabel(key); continue; }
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

type WrittenEntry = { title: string; body: string[] };

/** Split a written section into its dated entries. The sheet lists the newest entry first. */
function writtenEntries(lines: string[], marked: boolean) {
  const entries: WrittenEntry[] = [];
  for (const raw of lines) {
    // Without formatting marks, an entry is still recognizable by the date that ends its title.
    const heading = marked ? /^\s*#{3,6}\s+(.+?)\s*#*$/.exec(raw) : /^\s*(.{1,200}\(\d{4}-\d{2}-\d{2}\))\s*$/.exec(raw);
    if (heading) entries.push({ title: heading[1].trim(), body: [] });
    else if (raw.trim() && !/^\s*[-_=]{5,}\s*$/.test(raw)) {
      if (!entries.length) entries.push({ title: "", body: [] });
      entries[entries.length - 1].body.push(raw.trim());
    }
  }
  // A section that only says N/A holds no entry.
  return entries.filter(entry => entry.title || entry.body.some(line => !blank(line)));
}

/** "KEY: value" lines of a data section, in order. A heading such as "Average Usage:" names the Hours and Minutes under it. */
function dataPairs(lines: string[]) {
  const pairs: [string, string][] = [];
  const other: string[] = [];
  let prefix = "";
  let repeated = false;
  for (const raw of lines) {
    const line = raw.trim().replace(/^#{3,6}\s+/, "");
    if (!line || blank(line)) continue;
    const match = /^\**([^:*]{1,60}?)\s*:\**\s*(.*)$/.exec(line);
    if (!match) { other.push(line); prefix = ""; continue; }
    const key = match[1].trim(), value = match[2].trim();
    if (!value) { prefix = key; continue; }
    if (blank(value)) continue;
    const name = prefix && /^(?:from|to|hours|minutes)$/i.test(key) ? `${prefix} ${key}` : key;
    // A key printed twice starts a second block, such as another usage period. Its values are kept apart, never mixed into the first.
    repeated ||= pairs.some(([seen]) => normalize(seen) === normalize(name));
    if (repeated) other.push(`${dataLabel(name)}: ${value}`); else pairs.push([name, value]);
  }
  // A value counts as used only when the summary prints it. Everything else, a repeated key included, is returned by rest().
  const used = new Set<[string, string]>();
  const peek = (...names: string[]) => pairs.find(pair => !used.has(pair) && names.includes(normalize(pair[0])))?.[1];
  const get = (...names: string[]) => {
    const found = pairs.find(pair => !used.has(pair) && names.includes(normalize(pair[0])));
    if (found) used.add(found);
    return found?.[1];
  };
  const rest = () => [...other, ...pairs.filter(pair => !used.has(pair)).map(([key, value]) => `${dataLabel(key)}: ${value}`)];
  return { get, peek, rest, empty: !pairs.length && !other.length };
}

/** Report keys arrive in capitals. Abbreviations keep theirs. */
function dataLabel(key: string) {
  if (key !== key.toUpperCase()) return readable(key);
  return key.split(/\s+/).map((word, index) => /^(?:AHI|REM|RDI|ODI|RERA|EPR|HST|PSG|PAP|CPAP|APAP|SPO2|SAO2)$/.test(word) ? word
    : index === 0 ? word.charAt(0) + word.slice(1).toLowerCase() : word.toLowerCase()).join(" ");
}

const sameDate = (a: string | undefined, b: string | undefined) => Boolean(a && b) &&
  a!.replace(/-/g, "/").replace(/\b0+(?=\d)/g, "") === b!.replace(/-/g, "/").replace(/\b0+(?=\d)/g, "");

const number = (value: string | undefined) => value?.match(/\d+(?:\.\d+)?/)?.[0];
/** "11.7" becomes "11.7 cmH2O". A value that already carries a unit is left as written. */
const withUnit = (value: string, unit: string) => /[a-z%]/i.test(value) ? value : `${value} ${unit}`;

/** The PAP compliance block in the wording the PAP PDF import uses, so .cpap reads the same from either source. */
function complianceSummary(lines: string[]) {
  const { get, peek, rest } = dataPairs(lines);
  const summary: string[] = [];
  const period = get("usage period") ?? (peek("dates range from") && peek("dates range to") ? `${get("dates range from")} - ${get("dates range to")}` : undefined);
  if (period) summary.push(`PAP compliance period: ${period}.`);
  const days = (label: string, count: string | undefined, percentKey: string) => {
    if (!count) return;
    const percent = get(percentKey);
    summary.push(`${label}: ${count}${percent && !count.includes("%") ? ` (${percent.replace(/[()]/g, "")})` : ""}.`);
  };
  days("Usage days", get("usage days recorded"), "usage days percentage");
  days("Days with at least 4 hours", get("usage days 4 hours or more"), "usage days 4 hours or more percentage");
  const hours = number(peek("average usage hours")), minutes = number(peek("average usage minutes"));
  const average = peek("average usage days used") ?? peek("average usage total days");
  if (peek("average usage days used")) summary.push(`Average usage on days used: ${get("average usage days used")}.`);
  else if (average) summary.push(`Average usage across all days: ${get("average usage total days")}.`);
  else if (hours) summary.push(`Average usage: ${hours} hours${minutes ? ` ${minutes} minutes` : ""}.`);
  // The order's own hours and minutes are used up only when the line above already says the same.
  const repeats = (value: string | undefined, unit: string) => !value || new RegExp(`\\b${value}\\s*${unit}`, "i").test(average ?? "");
  if (hours && (!average || repeats(hours, "h") && repeats(minutes, "m"))) { get("average usage hours"); get("average usage minutes"); }
  // The device's own mode is preferred. An ordered mode that differs stays in the detail.
  const mode = get("therapy mode") ?? get("mode");
  if (peek("mode") && normalize(peek("mode")!) === normalize(mode ?? "")) get("mode");
  const low = number(peek("min pressure", "minimum pressure")), high = number(peek("max pressure", "maximum pressure"));
  if (low) get("min pressure", "minimum pressure");
  if (high) get("max pressure", "maximum pressure");
  const pressures = low && high ? `${low}-${high} cmH2O` : low || high ? `${low ?? high} cmH2O` : "";
  const settings = [mode, pressures].filter(Boolean).join(" ");
  if (settings) summary.push(`Settings: ${settings}.`);
  const pressure = get("95 th percentile cm h2 o pressure", "95th percentile pressure") ?? get("apappressure");
  if (pressure) summary.push(`95th percentile pressure: ${withUnit(pressure, "cmH2O")}.`);
  const leak = get("leak rate 95 th percentile", "95th percentile leak");
  if (leak) summary.push(`95th percentile leak: ${withUnit(leak, "L/min")}.`);
  const ahi = get("apnea hypopnea index") ?? get("average ahi");
  if (ahi) summary.push(`Residual AHI: ${withUnit(ahi, "events/hour")}.`);
  return { summary: summary.join("\n") || undefined, rest: rest() };
}

/** The measured values of the HST data block plus the interpretation of the same study's report. */
function hstSummary(data: string[], studies: WrittenEntry[], summarize: (text: string) => string | undefined) {
  const { get, rest, empty } = dataPairs(data);
  const lines: [label: string, value: string][] = [];
  // The summarizer reads dates as month/day/year.
  const date = get("recording date")?.replace(/^(\d{4})-(\d{1,2})-(\d{1,2})$/, "$2/$3/$1");
  if (date) lines.push(["Recording Date", date]);
  const hours = number(get("total recording hours")), minutes = number(get("total recording minutes"));
  const time = [hours && `${hours} hours`, minutes && `${minutes} minutes`].filter(Boolean).join(" ");
  if (time) lines.push(["Recording Time", time]);
  const measured: [string, string | undefined, string][] = [["AHI 3%", get("ahi 3"), ""], ["AHI 4%", get("ahi 4"), ""], ["RDI", get("rdi"), ""],
    ["Minimum SpO2", get("sao2 min", "spo2 min"), "%"], ["Mean SpO2", get("sao2 mean", "spo2 mean"), "%"]];
  for (const [label, value, unit] of measured) if (value) lines.push([label, value.endsWith(unit) ? value : value + unit]);
  // Only a report that is itself a home sleep test is summarized. A PSG that mentions an earlier HST is not.
  const reports = studies.filter(entry => /\bHST\b|home sleep (?:apnea )?(?:test|study)/i.test(entry.title || entry.body.join("\n")) &&
    entry.body.some(line => /^(?:interpretation|impression)\s*:|\bAHI\b/i.test(line)));
  const studyDate = (entry: WrittenEntry) => entry.body.map(line => /^Date of Study\s*:\s*(\S+)/i.exec(line)?.[1]).find(Boolean);
  // Numbers and interpretation are only joined when they describe the same night.
  const report = lines.length ? reports.find(entry => sameDate(studyDate(entry), date)) : reports[0];
  const from = report ? report.body.findIndex(line => /^(?:interpretation|impression)\s*:/i.test(line)) : -1;
  const narrative = report && lines.length ? report.body.slice(Math.max(0, from)) : report?.body ?? [];
  const summary = lines.length || report ? summarize([...lines.map(([label, value]) => `${label}: ${value}`), ...narrative].join("\n")) : undefined;
  // Whatever the summary does not show stays available: unread values, and the report text ahead of its interpretation.
  const shown = (value: string) => Boolean(summary) && new RegExp(`(?<![\\d.])${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\d.]*\\d)`).test(summary!);
  const unread = lines.filter(([, value]) => !shown(value)).map(([label, value]) => `${label}: ${value}`);
  return {
    summary, found: !empty, rest: [...unread, ...rest()],
    report: summary ? report : undefined,
    reportDetail: summary && report && lines.length && from > 0 ? report.body.slice(0, from).filter(line => !/^Date of Study\s*:/i.test(line)) : [],
  };
}

/** One line per medication from a form's Name, Strength and Frequency answers. */
function medicationLines(group: Group, fallback: string[]) {
  const medications: Record<string, string>[] = [];
  const notes = new Map<Record<string, string>, string[]>();
  const loose: string[] = [];
  for (const entry of group.entries) {
    if ("pair" in entry) {
      const key = entry.pair[0].toLowerCase();
      // Status is printed before the name, so a medication starts at its bullet, or where one of its answers repeats.
      if (!medications.length || key in medications[medications.length - 1]) medications.push({});
      medications[medications.length - 1][key] = entry.pair[1];
    } else if ("item" in entry) {
      if (/^is custom option\b/i.test(entry.item.name)) medications.push({});
      else loose.push(itemText(entry.item));
    } else if (!blank(entry.line)) {
      // A free-text line belongs to the medication it is printed under.
      const current = medications[medications.length - 1];
      if (current) notes.set(current, [...(notes.get(current) ?? []), entry.line]); else loose.push(entry.line);
    }
  }
  // A row with no name is not a medication. The bullet that opens each row is not an answer.
  if (!medications.some(medication => !blank(medication.name))) return fallback.filter(line => !/^is custom option\b/i.test(line));
  return [...loose, ...medications.filter(medication => !blank(medication.name)).map(medication => {
    const { name, strength, frequency, status, ...others } = medication;
    const extras = [...Object.entries(others).filter(([, value]) => !blank(value)).map(([key, value]) => `${readable(key)}: ${value}`), ...(notes.get(medication) ?? [])];
    return [name, blank(strength) ? "" : strength].filter(Boolean).join(" ") + (blank(frequency) ? "" : ` — ${frequency}`) +
      (blank(status) || /^active$/i.test(status) ? "" : ` (${status.toLowerCase()})`) + (extras.length ? ` (${extras.join("; ")})` : "");
  })].filter(line => !blank(line));
}

export function parseContextSheet(text: string, summarizeHst: (text: string) => string | undefined = () => undefined) {
  const fields: PdfMeasurements = {};
  const collected = new Map<ContextField, string[]>();
  // Sleep answers that only the intake form has are listed under their own heading once a newer form exists.
  const intakeSleep: string[] = [];
  let fromIntake = false;
  // Unfamiliar answers keep the order they have on the sheet, whichever form is read first.
  const unfamiliar: [order: number, line: string][] = [];
  let order = 0;
  const add = (field: ContextField, ...lines: (string | undefined)[]) => {
    const kept = lines.filter((line): line is string => !blank(line));
    if (!kept.length) return;
    if (fromIntake && field === "sleepQuestionnaire") intakeSleep.push(...kept);
    else if (field === "additional") unfamiliar.push(...kept.map((line): [number, string] => [order, line]));
    else collected.set(field, [...(collected.get(field) ?? []), ...kept]);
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
  const providerFlags = new Map<string, string>();
  const providerDetails = new Map<string, string>();
  let birthTime: number | undefined;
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

  const sheet = text.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
  // A paste has formatting marks when a section heading or a bold label still carries them. A stray "#" in a note does not count.
  const marked = sheet.split("\n").some(line => knownSections.test(/^\s*#{1,6}\s+(.+?)\s*#*\s*$/.exec(line)?.[1] ?? "") || /^\s*\*\*[^*]+\*\*/.test(line));
  const written: Record<"notes" | "studies" | "compliance" | "hstData", string[]> = { notes: [], studies: [], compliance: [], hstData: [] };
  const formLines: string[] = [];
  let target = formLines;
  const started = new Set<string>();
  for (const line of sheet.split("\n")) {
    // A note can contain a line that starts with "#", such as a signature. Only "##" or a section the sheet is known to print starts a section.
    const heading = marked ? /^(#{1,2})\s+(.+?)\s*#*$/.exec(line.trim()) : null;
    // A previous note is free text. Only a section the sheet is known to print, and has not printed yet, ends it.
    const inNote = target === written.notes;
    const known = (name: string) => knownSections.test(name) && !(inNote && started.has(normalize(name)));
    const title = heading ? (heading[1].length === 2 && !inNote || known(heading[2]) ? heading[2] : undefined)
      : !marked && known(line.trim()) ? line.trim() : undefined;
    if (title) {
      started.add(normalize(title));
      const kind = rawSections[normalize(title)];
      target = kind ? written[kind] : formLines;
      if (kind) continue;
    }
    target.push(line);
  }
  const studies = writtenEntries(written.studies, marked);
  const hst = hstSummary(written.hstData, studies, summarizeHst);
  const compliance = complianceSummary(written.compliance);
  // Answers that belong together are read from one form, so a total is never shown with another visit's ratings.
  const families: Record<string, string> = {
    "epworth sleepiness scale": "ess", "epworth score": "ess", "plato daytime": "plato", "plato nighttime": "plato", "plato score": "plato",
  };
  const familyForm = new Map<string, number>();
  let weightForm: number | undefined, bmiForm: number | undefined;

  // The newest answer to each question wins: the practice's own lists and follow-up forms come before the intake form.
  const groups = readGroups(formLines.join("\n"), marked);
  const newestFirst = [...groups.filter(group => !isOnboarding(group.section)), ...groups.filter(group => isOnboarding(group.section))];
  const hasFollowUp = groups.some(group => isFormSection(group.section) && !isOnboarding(group.section));
  const answered = new Set<string>();
  for (const group of newestFirst) {
    const section = normalize(group.section);
    const key = sameQuestion[normalize(group.label) || section] ?? (normalize(group.label) || section);
    fromIntake = hasFollowUp && isOnboarding(group.section);
    order = group.order;
    if (section === "demographics" || !section && /^(?:(?:patient )?name|dob|date of birth|age|gender|sex)$/.test(key)) {
      if (group.label && group.value) demographic(group.label, group.value);
      for (const [name, value] of pairsOf(group)) demographic(name, value);
      add("demographics", ...group.entries.flatMap(entry => "line" in entry ? [entry.line] : "item" in entry ? [itemText(entry.item)] : []));
      continue;
    }
    // A blank answer on a newer form is no answer, so the older one stands.
    if (group.label && answered.has(key)) continue;
    const family = families[key];
    if (family && familyForm.has(family) && familyForm.get(family) !== group.form) continue;
    // A medication row with no name, or a height or weight of zero, is no answer either.
    const gaveAnswer = key === "active medications" ? medicationLines(group, contentOf(group)).length > 0
      : key === "height" || key === "weight" ? !blank(group.value) || pairsOf(group).some(([, value]) => Number(value) > 0)
      : contentOf(group).length > 0;
    if ((group.label || !isFormSection(group.section)) && gaveAnswer) {
      answered.add(key);
      if (family) familyForm.set(family, group.form);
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
        if (fields.weight) weightForm = group.form;
        break;
      }
      case "bmi": if (!blank(group.value)) { fields.bmi = group.value; bmiForm = group.form; } break;
      case "allergic to medications": allergic = blank(group.value) ? undefined : group.value; break;
      case "medication allergies": case "drug allergies": case "allergies": add("allergies", ...contentOf(group)); break;
      case "active medications": case "current medications": case "medications": {
        const medications = medicationLines(group, contentOf(group));
        if (medications.length) add("meds", ...medications); else reportedBlank.add("meds");
        break;
      }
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
      case "general medical problems": case "past medical history": {
        const entries = group.entries.filter(entry => !("item" in entry && noneItem(entry.item)));
        if (entries.length < group.entries.length && !entries.length && blank(group.value)) reportedBlank.add("pastMedicalHistory");
        else add("pastMedicalHistory", ...contentOf({ ...group, entries }));
        break;
      }
      case "past surgical history": add("pastSurgicalHistory", ...contentOf(group)); break;
      case "specific medical problems": {
        const listed = itemsOf(group);
        // "None" ticked as the only problem means the patient reported no medical or surgical problems.
        if (listed.length && listed.every(noneItem)) { reportedBlank.add("pastSurgicalHistory"); break; }
        for (const entry of group.entries) {
          if (!("item" in entry) || noneItem(entry.item)) continue;
          const type = entry.item.details.find(([name]) => /^type$/i.test(name))?.[1] ?? "";
          add(/surg/i.test(type) ? "pastSurgicalHistory" : "pastMedicalHistory", itemText(entry.item, /surg|medical/i.test(type) ? ["type"] : []));
        }
        add("pastMedicalHistory", ...group.entries.flatMap(entry => "item" in entry ? [] : contentOf({ ...group, value: undefined, entries: [entry] })));
        break;
      }
      case "family medical conditions": case "family history": addOrBlank("familyHistory", group); break;
      case "marital status": add("socialHistory", blank(group.value) ? undefined : `Marital status: ${group.value}`); break;
      case "social statuses": case "social history": {
        // A status the patient ticked is printed as a bare option name, such as "caffeinate". The note states it plainly.
        const entries = group.entries.map(entry => "item" in entry ? { item: { ...entry.item, name: socialStatusText(entry.item.name) } } : entry);
        add("socialHistory", ...contentOf({ ...group, entries }).map(line => line.charAt(0).toUpperCase() + line.slice(1)));
        break;
      }
      case "sleep behaviors": case "sleep behaviours": {
        const behaviors = contentOf(group);
        if (behaviors.length) add("sleepQuestionnaire", `Sleep behaviors: ${behaviors.join("; ")}`);
        break;
      }
      case "personal sleep history": {
        const reported = itemsOf(group).map(entry => sleepHistoryItems[entry.name.toLowerCase()] ?? (/^[a-z]+[A-Z]/.test(entry.name) ? readable(entry.name) : itemText(entry))).filter(Boolean);
        if (reported.length) add("sleepQuestionnaire", `Sleep history: ${reported.join("; ")}`);
        add("sleepQuestionnaire", ...group.entries.flatMap(entry => "item" in entry ? [] : contentOf({ ...group, value: undefined, entries: [entry] })));
        break;
      }
      case "bad sleep": case "past sleep study": case "is on pap": case "drowsiness accident": {
        const reply = answer(group);
        // An intake "No" is out of date once the sheet holds a study, or a newer form describes the treatment.
        if (key === "is on pap" && /^no\b/i.test(reply) && fromIntake && (answered.has("current sleep treatment") || answered.has("pap nightly use") || compliance.summary)) break;
        if (key === "past sleep study" && /^no\b/i.test(reply) && (studies.length || hst.found)) break;
        if (reply) add("sleepQuestionnaire", `${key === "is on pap" ? "On PAP" : readable(group.label)}: ${reply}`);
        break;
      }
      case "new symptoms since last visit": case "new medications since last visit": case "current sleep treatment": case "pap mask issues": {
        const reply = answer(group);
        if (reply) add("sleepQuestionnaire", `${readable(group.label).replace(/^Pap\b/, "PAP")}: ${reply.replace(/; Description: /, "; ")}`);
        break;
      }
      case "sleep status": add("sleepQuestionnaire", blank(group.value) ? undefined : `Sleep status: ${group.value}`); break;
      case "pap nightly use": add("sleepQuestionnaire", blank(group.value) ? undefined : `PAP nightly use: ${group.value}`); break;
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
        if (sleepAnswers.has(key)) { add("sleepQuestionnaire", blank(group.value) ? undefined : sleepAnswerText[key]?.(group.value!) ?? `${readable(group.label)}: ${group.value}`); break; }
        // Nothing is discarded: unfamiliar answers and sections stay available under .additional.
        const content = contentOf(group);
        if (!content.length) break;
        const heading = group.label || (isFormSection(group.section) ? "" : group.section);
        if (!heading) add("additional", ...content);
        else if (group.label && !group.entries.length) add("additional", `${readable(heading)}: ${content.join("; ")}`);
        else add("additional", `${readable(heading)} — ${content.join("; ")}`);
      }
    }
  }

  fromIntake = false;
  // Intake answers are labelled whenever a newer form was filled in, even if that form asked no sleep questions.
  const followUpAnswered = groups.some(group => isFormSection(group.section) && !isOnboarding(group.section) && contentOf(group).length > 0);
  if (intakeSleep.length) add("sleepQuestionnaire", ...(followUpAnswered ? ["Reported at intake:"] : []), ...intakeSleep);

  // Written sections. The newest note or study is listed first on the sheet.
  // A previous note is kept whole, an "N/A" line included.
  const notes = writtenEntries(written.notes, marked).flatMap(note => [note.title, ...note.body].filter(Boolean));
  if (notes.length) collected.set("previousNote", [...(collected.get("previousNote") ?? []), ...notes]);
  if (hst.summary) fields.hst = hst.summary;
  if (compliance.summary) fields.cpap = compliance.summary;
  unfamiliar.sort((a, b) => a[0] - b[0]);
  order = Infinity;
  if (hst.rest.length) add("additional", `HST data report — ${hst.rest.join("; ")}`);
  if (compliance.rest.length) add("additional", `PAP compliance detail — ${compliance.rest.join("; ")}`);
  for (const study of studies) {
    if (study === hst.report) {
      if (hst.reportDetail.length) add("additional", `HST report detail — ${study.title || "untitled"}`, ...hst.reportDetail);
      continue;
    }
    add("additional", `Prior sleep study — ${study.title || "untitled"}${study.body.length ? "" : " (no details on the sheet)"}`, ...study.body);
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
  // A BMI printed on an older form than the weight in use describes the old weight.
  if (fields.bmi && weightForm !== undefined && bmiForm !== weightForm && heightInches && weightPounds) fields.bmi = undefined;
  if (!fields.bmi && heightInches && weightPounds && heightInches >= 20 && heightInches <= 100) {
    fields.bmi = String(Math.round((703 * weightPounds) / (heightInches * heightInches) * 10) / 10);
    bmiCalculated = true;
  }
  // The same answer can arrive from two questions, such as "None" for both medical problem lists.
  const listed = new Set<ContextField>(["diagnoses", "symptoms", "meds", "allergies", "pastMedicalHistory", "pastSurgicalHistory", "familyHistory", "socialHistory"]);
  if (unfamiliar.length) collected.set("additional", unfamiliar.map(([, line]) => line));
  for (const [field, lines] of collected) {
    fields[field] = (listed.has(field) ? lines.filter((line, index) => lines.findIndex(other => normalize(other) === normalize(line)) === index) : lines).join("\n");
  }

  const sections: ContextSection[] = [];
  for (const [field, label] of fieldLabels) {
    const value = fields[field];
    if (value) sections.push({ field, label: field === "bmi" && bmiCalculated ? "BMI (calculated)" : label, value });
  }
  const missing = fieldLabels.filter(([field]) => expected.includes(field) && !fields[field]).map(([, label]) => label);
  return { fields, sections, missing, birthTime };
}
