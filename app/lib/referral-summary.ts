import { referralLabels } from "./referral";
import type { PdfMeasurements } from "./types";

type Section = keyof typeof referralLabels;
const boilerplate = /^(?:(?:current )?medications? (?:reviewed|reconciled)|allergies reviewed|history reviewed|reviewed (?:and updated|with (?:the )?patient)|dose\s+route\s+frequency|medication\s+(?:dose|sig)|diagnosis\s+(?:code|date)|procedure\s+date|see (?:above|below|chart|attached)|please (?:call|fax|contact|schedule)|thank you for|electronically signed|confidentiality notice|this (?:fax|message) is|next appointment|follow[- ]up (?:appointment|in|with))\b/i;

export function conciseEntry(section: Section, raw: string) {
  let text = raw.replace(/^\s*[-•●]\s+/, "").trim();
  if (!text || boilerplate.test(text) || /^[\W_]+$/u.test(text)) return "";
  if (section === "pastMedicalHistory" || section === "pastSurgicalHistory") {
    // Remove introductory wording only. Negation, uncertainty and historical status stay with the finding.
    text = text.replace(/^(?:(?:the patient|he|she|they)\s+(?:has (?:a )?(?:past )?(?:medical |surgical )?history (?:of|significant for)|(?:was|were) diagnosed with|previously underwent|underwent)|(?:(?:the patient's |his |her )?(?:past )?(?:medical|surgical) history|PMH|PSH) (?:includes|is (?:notable|significant) for)|(?:status post|s\/p))\s+/i, "")
      .replace(/^(?:diagnosis|procedure)\s*:\s*/i, "")
      .replace(/^(?:the patient|he|she) has\s+(?!(?:no|not)\b)/i, "")
      .replace(/,\s*(?:(?:both|all) (?:documented|noted|reviewed)|(?:which|as) (?:was |were )?(?:documented|noted) (?:in|during))\b.*$/i, "");
  } else if (section === "meds") {
    text = text.replace(/^(?:the patient|he|she|they)\s+(?:currently\s+)?(?:takes?|is taking|are taking)\s+/i, "")
      .replace(/^(?:the patient|he|she|they)\s+(?=(?:stopped|discontinued|no longer takes)\b)/i, "");
  } else if (section === "socialHistory") {
    text = text.replace(/^(?:the patient|he|she|they)\s+(?=(?:quit|smokes?|drinks?|lives?|works?|denies|never)\b)/i, "");
  }
  return text.replace(/\.$/, "").trim();
}

const demographics = { name: "Name", age: "Age", gender: "Gender" } as const;
const oneLineFields = new Set<string>([...Object.keys(demographics), "height", "weight", "bmi"]);
/** Any imported field with a dot phrase can appear in the summary panel. */
export type ReferralField = Exclude<keyof PdfMeasurements, "dateOfBirth">;
export type ReferralSection = { field: ReferralField; label: string; value: string };

export function referralSections(fields: PdfMeasurements) {
  const sections: ReferralSection[] = [];
  for (const field of Object.keys(referralLabels) as Section[]) {
    if (field === "ess" || field === "sleepQuestionnaire") {
      const value = fields[field];
      if (value) sections.push({ field, label: referralLabels[field], value });
      continue;
    }
    const items: string[] = [];
    const seen = new Set<string>();
    for (const raw of fields[field]?.split(/\n|(?<=[.!?])\s+(?=(?:please |thank you |follow[- ]up |electronically signed|this fax )\b)/i) || []) {
      const entry = conciseEntry(field, raw);
      const key = entry.toLowerCase().replace(/\s+/g, " ");
      // Medication directions can legitimately recur for different drugs.
      if (entry && (!seen.has(key) || (field === "meds" && /^(?:take|inject|inhale|apply|at bedtime|by mouth|once|twice|daily)\b/i.test(entry)))) items.push(entry);
      seen.add(key);
    }
    if (items.length) sections.push({ field, label: referralLabels[field], value: items.join("\n") });
  }
  if (!sections.length) throw new Error("No clinical history found for the referral summary. Original PDF kept.");
  const header: ReferralSection[] = [];
  for (const field of Object.keys(demographics) as (keyof typeof demographics)[]) {
    if (fields[field]) header.push({ field, label: demographics[field], value: fields[field] });
  }
  return [...header, ...sections];
}

export function referralSummary(sections: ReferralSection[]) {
  const header: string[] = [];
  const body: string[] = [];
  for (const { field, label, value } of sections) {
    if (!value.trim()) continue;
    if (oneLineFields.has(field)) header.push(`${label}: ${value}`);
    else body.push(`${label}\n${value}`);
  }
  return [header.join("\n"), ...body].filter(Boolean).join("\n\n");
}
