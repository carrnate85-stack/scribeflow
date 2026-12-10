import type { PdfMeasurements } from "./types";
import { referralDemographics } from "./referral-demographics";
import { epworthHeading } from "./epworth";
import { extractSleepFormFields } from "./pdf";

export const referralLabels = {
  meds: "Medications",
  allergies: "Allergies",
  pastMedicalHistory: "Past medical history",
  pastSurgicalHistory: "Past surgical history",
  socialHistory: "Social history",
  familyHistory: "Family history",
  ess: "Epworth Sleepiness Scale",
  sleepQuestionnaire: "Sleep questionnaire",
} as const;

type Section = Exclude<keyof typeof referralLabels, "ess" | "sleepQuestionnaire">;
const headings: Record<Section, string[]> = {
  meds: ["current outpatient medications", "outpatient medications", "current medications", "active medications", "home medications", "medications on file", "medications prior to visit", "medication list", "medications", "current meds", "home meds", "meds"],
  allergies: ["the patient is allergic to the following medications", "allergies and adverse reactions", "allergies/intolerances", "allergies and intolerances", "medication allergies", "drug allergies", "allergies", "allergy list"],
  pastMedicalHistory: ["past medical history", "medical history", "active problem list", "problem list", "comorbidities", "PMHx", "PMH"],
  pastSurgicalHistory: ["past surgical history", "surgical history", "surgical hx", "PSHx", "PSH"],
  socialHistory: ["patient reports the following social history", "social history", "social hx", "SocHx", "SHx"],
  familyHistory: ["family medical history", "family history", "family hx", "FamHx", "FHx", "FH"],
};
const stops = [
  "sleep questionnaire", epworthHeading, "weight health",
  "reason for referral", "referral reason", "chief complaint", "CC", "history of present illness", "HPI",
  "review of systems", "ROS",
  "physical exam", "physical examination", "exam", "vitals", "vital signs", "labs", "test results",
  "assessment and plan", "assessment/plan", "assessment", "impression", "plan", "orders", "follow-up",
  "discontinued medications", "historical medications", "prior medications", "medication changes",
  "patient demographics", "patient information", "referring provider", "referring physician",
  "referral information", "insurance", "encounter diagnoses", "instructions", "electronically signed by",
  "immunizations", "procedures", "results", "laboratory results", "imaging", "physical findings",
  "hospital course", "patient instructions", "plan of care", "appointments", "care team", "referrals",
  "insurance information", "coverage information", "billing information", "authorization details",
  "referral details", "order details", "encounter information", "contact information",
  "guarantor information", "emergency contact", "referring provider information", "fax cover sheet",
];
const sections = new Map<string, Section>();
for (const [key, aliases] of Object.entries(headings)) {
  for (const alias of aliases) sections.set(alias.toLowerCase(), key as Section);
}
const labels = [...sections.keys(), ...stops].sort((a, b) => b.length - a.length).join("|");
const inlineLabel = new RegExp(`(?:^|[ \\t]+)((?:${labels})[ \\t]*:)`, "gi");
const heading = new RegExp(`^(${labels})(?:\\s*[:–—]\\s*|\\s+-\\s+|\\s*$)(.*)$`, "i");
const demographics = /^(?:patient(?:['’]s)?(?: name| age| gender| sex)?|name|DOB|date of birth|MRN|patient ID|age|gender(?: identity)?|sex(?:\/gender)?|address|phone|fax|referral date)\s*:/i;
const adminLine = /^(?:page\s+\d+(?:\s*(?:of|\/)\s*\d+)?\b|(?:printed (?:on|by)|generated (?:on|by)|electronically signed by|faxed (?:on|by)|thank you for (?:your|this) referral|this (?:facsimile|fax|message) (?:contains|is intended))\b|(?:tel(?:ephone)?|fax(?: number)?|NPI|insurance ID|member ID|account number|authorization number|provider name|referral status|appointment date)\s*[:#]|https?:\/\/|www\.)/i;
const subheadings = /^(?:tobacco(?: use)?|smoking(?: status)?|alcohol(?: use)?|drug use|substance use|occupation|marital status|living situation|mother|father|sister|brother|maternal grandmother|maternal grandfather|paternal grandmother|paternal grandfather|reaction|allergen|dose|dosage|frequency|sig|status|onset|diagnosis)\s*:/i;

export function extractReferral(text: string, narrative?: string[]): PdfMeasurements {
  const result: PdfMeasurements = {};
  const headerRows: string[] = [];
  const blocks = new Map<Section, Set<string>>();
  let block: string[] = [];
  function flushSection() {
    if (active && block.length) {
      const value = block.join("\n");
      const seen = blocks.get(active) ?? new Set<string>();
      const normalized = value.toLowerCase().replace(/\s+/g, " ");
      if (!seen.has(normalized)) result[active] = result[active] ? result[active] + "\n" + value : value;
      seen.add(normalized);
      blocks.set(active, seen);
    }
    block = [];
  }
  const lines = text.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").split("\n");
  let active: Section | undefined;
  let readNarrative = true;
  let inHeader = true;
  let patientHeader = false;
  let paragraph = "";
  function flushParagraph() {
    if (paragraph && narrative) {
      const sentences = paragraph.split(/(?<=[.!?])\s+(?=[A-Z])|[,;]\s+(?:and\s+)?(?=(?:his|her|their|the patient's)\s+(?:mother|father|sister|brother|parent)\b)/i);
      narrative.push(...sentences.map(sentence => sentence.trim()).filter(Boolean));
    }
    paragraph = "";
  }
  for (let index = 0; index < lines.length; index++) {
    let line = lines[index].trim().replace(/[ \t]+/g, " ");
    const next = lines[index + 1]?.trim();
    if (/^(?:patient(?:['’]s)? name|patient age|age|gender(?: identity)?|DOB|date of birth):$/i.test(line) &&
        next && !next.includes(":") && !heading.test(next) && !adminLine.test(next)) {
      line += " " + next;
      index++;
    }
    if (!line) { flushParagraph(); continue; }
    if (adminLine.test(line)) { flushParagraph(); continue; }
    if (narrative && /^(?:dear\s+|(?:(?:referring )?(?:provider|physician)(?: name)?|referral date|clinic|to|from)\s*:|(?:referral(?: letter)?|sincerely|regards)[,.]?$)/i.test(line)) {
      flushParagraph();
      if (!active) readNarrative = true;
      continue;
    }
    // Only explicit patient identifiers can establish an encounter. A provider also has a name.
    const parts = line.replace(inlineLabel, "\n$1").trim().split("\n");
    for (const part of parts) {
      const match = part.match(heading);
      let value = part;
      if (match) {
        flushParagraph();
        flushSection();
        active = sections.get(match[1].toLowerCase());
        inHeader = /^(?:patient information|patient demographics)$/i.test(match[1]);
        patientHeader = inHeader;
        readNarrative = /^(?:history of present illness|HPI|reason for referral|chief complaint|CC)$/i.test(match[1]);
        value = match[2].trim();
        if (value && result.socialHistory && /^patient reports the following social history$/i.test(match[1])) value = part;
      } else if (/^(?:NKDA|NKA|no known (?:drug |medication )?allergies)\.?$/i.test(part)) {
        flushParagraph();
        flushSection();
        active = "allergies";
      } else if (demographics.test(part)) {
        if (/^patient(?:['’]s)?(?: name)?\s*:/i.test(part)) inHeader = true;
        const genericName = /^name\s*:/i.test(part);
        if ((inHeader || /^patient (?:age|gender)\s*:/i.test(part)) &&
          (!genericName || patientHeader || /\b(?:dob|date of birth)\s*:/i.test(part))) headerRows.push(part);
        // Page headers often repeat inside a continued list.
        flushParagraph();
        continue;
      } else if (!subheadings.test(part) && (/^[\p{L}][\p{L} /&-]{1,55}:$/u.test(part) || /^(?:signed by|electronically signed|printed (?:on|by))\b/i.test(part))) {
        flushParagraph();
        flushSection();
        active = undefined;
        inHeader = false;
        readNarrative = false;
      }
      if (active && value) block.push(value);
      else if (narrative && readNarrative && value) paragraph += (paragraph ? " " : "") + value;
    }
  }
  flushParagraph();
  flushSection();
  Object.assign(result, extractSleepFormFields(text));
  Object.assign(result, referralDemographics(headerRows));
  if (!narrative?.length && !Object.keys(referralLabels).some(key => result[key as Section])) {
    throw new Error("No medication, allergy, or history sections were found. The referral was kept.");
  }
  return result;
}
