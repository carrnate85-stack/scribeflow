import { parseBirthDate } from "./pdf";
import type { PdfMeasurements } from "./types";
import type { ReferralField, ReferralSection } from "./referral-summary";

/** What the local key service returns for a referral. Every entry is untrusted until checked against the PDF text. */
export type GptReferralReply = Partial<Record<string, string | string[]>>;

/** Summary order. Each field is a dot phrase the note already understands. */
const sectionLabels: [ReferralField, string][] = [
  ["name", "Name"], ["age", "Age"], ["gender", "Gender"], ["height", "Height"], ["weight", "Weight"], ["bmi", "BMI"],
  ["demographics", "Demographics"], ["diagnoses", "Referral diagnoses"], ["visitGoals", "Reason for referral"], ["symptoms", "Symptoms"],
  ["meds", "Medications"], ["allergies", "Allergies"], ["pastMedicalHistory", "Past medical history"],
  ["pastSurgicalHistory", "Past surgical history"], ["familyHistory", "Family history"], ["socialHistory", "Social history"],
  ["sleepQuestionnaire", "Sleep history"], ["ess", "Epworth Sleepiness Scale"], ["hst", "Sleep study results"], ["cpap", "PAP therapy"],
  ["providers", "Providers"], ["orders", "Orders"], ["additional", "Additional information"],
];
const listFields = ["diagnoses", "visitGoals", "symptoms", "meds", "allergies", "pastMedicalHistory", "pastSurgicalHistory",
  "familyHistory", "socialHistory", "sleepQuestionnaire", "ess", "hst", "cpap", "orders", "additional"] as const;
const identityFields = new Set<ReferralField>(["name", "age", "gender", "demographics"]);

const tokensOf = (value: string) => value.toLowerCase().normalize("NFKD").match(/\d+(?:\.\d+)?|\p{L}+/gu) ?? [];
const isNumber = (token: string) => /^\d/.test(token);
const canonical = (token: string) => isNumber(token) ? String(Number(token)) : token;

/**
 * Keep an entry only when the referral itself contains it: every word and every number, close together.
 * A dose, date, score or diagnosis can then never be invented, and a dose cannot be moved to a distant drug.
 */
function sourceChecker(text: string) {
  const source = tokensOf(text).map(canonical);
  const known = new Set(source);
  // PDF text can split a word across items or lines.
  const joined = text.toLowerCase().normalize("NFKD").replace(/[^\p{L}]/gu, "");
  return (entry: string) => {
    const needed = new Set<string>();
    let rejoined = 0;
    for (const token of tokensOf(entry)) {
      if (known.has(canonical(token))) needed.add(canonical(token));
      else if (isNumber(token) || token.length < 4 || !joined.includes(token)) return false;
      else rejoined++;
    }
    if (!needed.size) return rejoined > 0;
    // The words must sit within a few lines of each other somewhere in the referral.
    const span = 60 + needed.size * 6;
    const counts = new Map<string, number>();
    let found = 0;
    for (let right = 0; right < source.length; right++) {
      const entering = source[right];
      if (needed.has(entering)) {
        counts.set(entering, (counts.get(entering) ?? 0) + 1);
        if (counts.get(entering) === 1) found++;
      }
      const leaving = source[right - span];
      if (leaving !== undefined && needed.has(leaving)) {
        counts.set(leaving, counts.get(leaving)! - 1);
        if (counts.get(leaving) === 0) found--;
      }
      if (found === needed.size) return true;
    }
    return false;
  };
}

export function verifyGptReferral(text: string, reply: GptReferralReply, local: PdfMeasurements = {}) {
  const inSource = sourceChecker(text);
  const dropped: string[] = [];
  const scalar = (field: string) => {
    const value = reply[field];
    if (typeof value !== "string" || !value.trim()) return undefined;
    if (inSource(value)) return value.trim();
    dropped.push(value.trim());
    return undefined;
  };
  const list = (field: string) => {
    const value = reply[field];
    const kept: string[] = [];
    const seen = new Set<string>();
    for (const raw of Array.isArray(value) ? value : []) {
      const entry = typeof raw === "string" ? raw.replace(/^\s*[-•●]\s+/, "").replace(/\s+/g, " ").trim() : "";
      const key = entry.toLowerCase();
      if (!entry || seen.has(key)) continue;
      seen.add(key);
      if (inSource(entry)) kept.push(entry); else dropped.push(entry);
    }
    return kept;
  };

  const fields: PdfMeasurements = {};
  // The header rows of the referral decide who the patient is. GPT only fills what they leave open.
  const gptName = scalar("name");
  fields.name = local.name ?? (gptName && /^[\p{L}][\p{L}\p{M} .,'’-]{1,99}$/u.test(gptName) && gptName.split(/[ ,]+/).filter(Boolean).length > 1 ? gptName : undefined);
  const writtenBirthDate = scalar("dateOfBirth");
  const birth = parseBirthDate(writtenBirthDate);
  fields.dateOfBirth = local.dateOfBirth ?? birth?.date;
  fields.age = local.age ?? birth?.age ?? scalar("age")?.match(/^\d{1,3}(?=\s*(?:y|$))/i)?.[0];
  const gender = scalar("gender")?.toLowerCase();
  fields.gender = local.gender ?? (gender && /^[\p{L}][\p{L} -]{0,39}$/u.test(gender) ? ({ m: "male", f: "female" } as Record<string, string>)[gender] ?? gender : undefined);
  fields.height = scalar("height");
  fields.weight = scalar("weight");
  fields.bmi = scalar("bmi");
  for (const field of listFields) {
    const value = list(field).join("\n");
    // The questionnaire forms have their own exact reader. Elsewhere GPT's reading comes first.
    fields[field] = (field === "ess" || field === "sleepQuestionnaire" ? local[field] || value : value || local[field]) || undefined;
  }
  const referring = scalar("referringProvider"), primary = scalar("primaryCareProvider");
  fields.providers = [referring && `Referring provider: ${referring}`, primary && `Primary care provider: ${primary}`].filter(Boolean).join("\n") || undefined;
  const contact = list("demographics");
  fields.demographics = [fields.name && `Name: ${fields.name}`, writtenBirthDate && birth && `DOB: ${writtenBirthDate}`,
    fields.gender && `Gender: ${fields.gender}`, ...contact].filter(Boolean).join("\n") || undefined;

  const sections: ReferralSection[] = [];
  for (const [field, label] of sectionLabels) {
    const value = fields[field];
    if (value) sections.push({ field, label, value }); else delete fields[field];
  }
  if (!fields.dateOfBirth) delete fields.dateOfBirth;
  if (!sections.some(section => !identityFields.has(section.field))) throw new Error("GPT found no clinical history in this referral.");
  return { fields, sections, dropped };
}

const service = "http://127.0.0.1:43111/gpt/";

/** True when an OpenAI key is saved on this PC and its billing is not on hold. */
export async function gptReferralAvailable(signal: AbortSignal) {
  try {
    const response = await fetch(service + "key", { cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]) });
    const state = await response.json() as { configured?: boolean; billingBlocked?: boolean };
    return response.ok && state.configured === true && state.billingBlocked !== true;
  } catch { return false; }
}

export async function requestGptReferral(text: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const response = await fetch(service + "referral", {
    method: "POST", redirect: "error", credentials: "omit", cache: "no-store",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(150000)]),
  });
  const data = await response.json() as { fields?: GptReferralReply; error?: string; billingBlocked?: boolean };
  if (!response.ok || !data.fields) throw new Error(data.billingBlocked ? "GPT is paused for billing." : data.error || "GPT could not read this referral.");
  return data.fields;
}
