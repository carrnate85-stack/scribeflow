import type { PdfMeasurements } from "./types";
import { plainTextToHtml } from "./html";
import { epworthHeading, extractEpworth } from "./epworth";

export const pdfFieldTokens = [
  ".cpap",
  ".hst",
  ".name",
  ".age",
  ".gender",
  ".height",
  ".weight",
  ".bmi",
  ".meds",
  ".allergies",
  ".pastmedicalhistory",
  ".pastsurgicalhistory",
  ".sleepquestionnaire",
  ".ess",
  ".familyhistory",
  ".socialhistory",
  ".demographics",
  ".diagnoses",
  ".visitgoals",
  ".symptoms",
  ".plato",
  ".providers",
  ".orders",
  ".previousnote",
  ".additional",
] as const;

export function parseBirthDate(value: string | undefined) {
  if (!value) return undefined;
  const match = /^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4}|\d{2})$/.exec(
    value.replace(/^(\d{4})-(\d{1,2})-(\d{1,2})$/, "$2/$3/$1"),
  );
  if (!match) return undefined;

  const today = new Date();
  const month = Number(match[1]);
  const day = Number(match[2]);
  let year = Number(match[3]);
  if (match[3].length === 2) {
    const currentTwoDigitYear = today.getFullYear() % 100;
    year += year <= currentTwoDigitYear ? 2000 : 1900;
  }

  const parsedDate = new Date(year, month - 1, day);
  if (
    parsedDate.getFullYear() !== year ||
    parsedDate.getMonth() !== month - 1 ||
    parsedDate.getDate() !== day
  ) {
    return undefined;
  }

  let age = today.getFullYear() - year;
  const birthdayHasPassed =
    today.getMonth() > month - 1 ||
    (today.getMonth() === month - 1 && today.getDate() >= day);
  if (!birthdayHasPassed) age -= 1;
  if (age < 0 || age > 130) return undefined;
  return { date: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`, age: String(age) };
}

export function extractPatientBirthDate(text: string) {
  const match = /\b(?:Date of Birth|DOB)\s*:\s*(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/. -]\d{1,2}[/. -](?:\d{4}|\d{2}))\b/i.exec(text);
  return parseBirthDate(match?.[1]);
}

export function calculateAgeFromDateOfBirth(value: string | undefined) {
  return parseBirthDate(value)?.age;
}

export function formatImportedWeight(value: string | undefined) {
  if (!value) return undefined;
  const match = value.match(
    /^(\d{1,4}(?:\.\d+)?)\s*(kg|kgs|kilograms|lb|lbs|pounds)?$/i,
  );
  if (!match) return value;

  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return value;
  const unit = match[2]?.toLowerCase();
  const roundToOneDecimal = (number: number) =>
    String(Math.round(number * 10) / 10);

  if (unit === "kg" || unit === "kgs" || unit === "kilograms") {
    const pounds = amount / 0.45359237;
    return `${roundToOneDecimal(pounds)} lbs (${roundToOneDecimal(amount)} kg)`;
  }

  const kilograms = amount * 0.45359237;
  return `${roundToOneDecimal(amount)} lbs (${roundToOneDecimal(kilograms)} kg)`;
}

export function extractCpapSummary(text: string) {
  const normalizedText = text.replace(/\u00a0/g, " ").replace(/\s+/g, " ");
  const findValue = (patterns: RegExp[]) => {
    for (const pattern of patterns) {
      const match = normalizedText.match(pattern);
      if (match?.[1]) return match[1].replace(/\s+/g, " ").trim();
    }
    return undefined;
  };

  const reportPeriod = findValue([
    /\bUsage\s+(\d{1,2}\/\d{1,2}\/\d{2,4}\s*-\s*\d{1,2}\/\d{1,2}\/\d{2,4})\b/i,
    /\bReport(?:ing)? Period\s*:?\s*(\d{1,2}\/\d{1,2}\/\d{2,4}\s*-\s*\d{1,2}\/\d{1,2}\/\d{2,4})\b/i,
  ]);
  const usageDays = findValue([
    /\bUsage days\s+(\d+\/\d+(?:\s+days?)?\s*\(\d+%\))/i,
    /\bDays used\s+(\d+\/\d+(?:\s+days?)?\s*\(\d+%\))/i,
  ]);
  const fourHourUsage = findValue([
    /(?:>=|≥)\s*4\s*hours?(?:\s+days)?\s+(\d+(?:\/\d+)?(?:\s+days?)?\s*\(\d+%\))/i,
  ]);
  const usedDayAverage = findValue([
    /\bAverage usage\s*\(days used\)\s+(\d+\s+hours?(?:\s+\d+\s+minutes?)?)/i,
    /\bUsed\/day\s*\(avg\.\)\s+(\d+(?:\.\d+)?\s*(?:hrs?|hours?))/i,
  ]);
  const totalDayAverage = findValue([
    /\bAverage usage\s*\(total days\)\s+(\d+\s+hours?(?:\s+\d+\s+minutes?)?)/i,
  ]);
  const mode = findValue([
    /\bMode\s+(.{1,40}?)(?=\s+(?:(?:Set\s+)?(?:Min|Max|Set)\s+Pressure|Pressure\s*-\s*cmH2O|EPR|Ramp|AHI\b))/i,
    /\bMode\s+([A-Za-z][A-Za-z0-9-]*)\b/i,
  ]);
  const minimumPressure = findValue([
    /\b(?:Set\s+)?Min(?:imum)? Pressure\s+(\d+(?:\.\d+)?)\b/i,
    /\bMin EPAP\s+(\d+(?:\.\d+)?)\b/i,
  ]);
  const maximumPressure = findValue([
    /\b(?:Set\s+)?Max(?:imum)? Pressure\s+(\d+(?:\.\d+)?)\b/i,
    /\bMax IPAP\s+(\d+(?:\.\d+)?)\b/i,
  ]);
  const fixedPressure = findValue([
    /\bSet Pressure\s+(\d+(?:\.\d+)?)\b/i,
    /\bCPAP Pressure\s+(\d+(?:\.\d+)?)\b/i,
  ]);
  const pressure95 = findValue([
    /\bPressure\s*-\s*cmH2O[\s\S]{0,120}?95th percentile\s*:\s*(\d+(?:\.\d+)?)\b/i,
    /\b95(?:th)? percentile pressure\s*:?\s*(\d+(?:\.\d+)?)\b/i,
  ]);
  const leak95 = findValue([
    /\bLeaks?\s*-\s*L\/min[\s\S]{0,120}?95th percentile\s*:\s*(\d+(?:\.\d+)?)\b/i,
    /\b95(?:th)? percentile leaks?\s*:?\s*(\d+(?:\.\d+)?)\b/i,
  ]);
  const ahi = findValue([
    /\bEvents per hour\b[\s\S]{0,180}?\bAHI\s*:?\s*(\d+(?:\.\d+)?)\b/i,
    /\bAHI\s*\(events\/hour\)\s*:?\s*(\d+(?:\.\d+)?)\b/i,
    /\bAHI\s*:\s*(\d+(?:\.\d+)?)\b/i,
  ]);

  if (!usageDays && !fourHourUsage && !usedDayAverage && !totalDayAverage && !mode && !pressure95 && !leak95 && !ahi) {
    return undefined;
  }

  const lines: string[] = [];
  if (reportPeriod) lines.push(`PAP compliance period: ${reportPeriod}.`);

  if (usageDays) lines.push(`Usage days: ${usageDays}.`);
  if (fourHourUsage) {
    lines.push(`Days with at least 4 hours: ${fourHourUsage}.`);
  }
  if (usedDayAverage) {
    lines.push(`Average usage on days used: ${usedDayAverage}.`);
  } else if (totalDayAverage) {
    lines.push(`Average usage across all days: ${totalDayAverage}.`);
  }

  let settings = mode;
  if (minimumPressure && maximumPressure) {
    settings = `${mode ? `${mode} ` : ""}${minimumPressure}-${maximumPressure} cmH2O`;
  } else if (fixedPressure) {
    settings = `${mode ? `${mode} ` : ""}${fixedPressure} cmH2O`;
  }
  if (settings) lines.push(`Settings: ${settings}.`);
  if (pressure95) {
    lines.push(`95th percentile pressure: ${pressure95} cmH2O.`);
  }
  if (leak95) lines.push(`95th percentile leak: ${leak95} L/min.`);
  if (ahi) lines.push(`Residual AHI: ${ahi} events/hour.`);
  return lines.join("\n");
}

export function normalizePatientName(value: string) {
  const commaParts = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(",")
    .map((part) => part.match(/[a-z0-9]+/g) || []);
  const isSuffix = (token: string) => /^(?:jr|sr|ii|iii|iv)$/.test(token);
  const surnameFirst = commaParts.length > 1 && !commaParts[1].every(isSuffix);
  const tokens =
    surnameFirst
      ? [...commaParts.slice(1).flat(), ...commaParts[0]]
      : commaParts.flat();
  const meaningfulTokens = tokens.filter(token => !isSuffix(token));
  return {
    first: meaningfulTokens[0] || "",
    last: meaningfulTokens[meaningfulTokens.length - 1] || "",
    suffix: tokens.find(isSuffix),
  };
}

export function extractHstPatientName(text: string) {
  const sectionText = text
    .replace(/\u00a0/g, " ")
    .replace(/\r\n?/g, "\n");
  const normalizedText = sectionText.replace(/\s+/g, " ").trim();
  const lastName = normalizedText.match(
    /\bLast Name\s*[:=-]\s*([A-Za-zÀ-ž][A-Za-zÀ-ž .'-]{0,59}?)(?=\s+First Name\s*[:=-]|\s+(?:DOB|Date of Birth|MRN|Medical Record|Patient ID|Gender|Sex|Age|Study Date|Date of Study)\s*[:=-]|$)/i,
  )?.[1];
  const firstName = normalizedText.match(
    /\bFirst Name\s*[:=-]\s*([A-Za-zÀ-ž][A-Za-zÀ-ž .'-]{0,59}?)(?=\s+Last Name\s*[:=-]|\s+(?:DOB|Date of Birth|MRN|Medical Record|Patient ID|Gender|Sex|Age|Study Date|Date of Study)\s*[:=-]|$)/i,
  )?.[1];
  if (firstName && lastName) return `${firstName.trim()} ${lastName.trim()}`;

  const labeledLine = sectionText.match(
    /(?:^|\n)\s*(?:Patient(?:'s)?(?:\s+Name)?|Name)\s*[:=-]\s*([^\n]{2,100})/i,
  )?.[1];
  if (!labeledLine) return undefined;
  const cleanedName = labeledLine
    .replace(
      /\s+(?:DOB|Date of Birth|MRN|Medical Record(?: Number)?|Patient ID|Gender|Sex|Age|Study Date|Date of Study)\s*[:=-].*$/i,
      "",
    )
    .trim();
  return cleanedName || undefined;
}

export function patientNamesMatch(intakeName: string, hstName: string) {
  const intake = normalizePatientName(intakeName);
  const hst = normalizePatientName(hstName);
  return Boolean(
    intake.first &&
      intake.last &&
      hst.first &&
      hst.last &&
      intake.first === hst.first &&
      intake.last === hst.last &&
      (!intake.suffix || !hst.suffix || intake.suffix === hst.suffix),
  );
}

export function extractHstSummary(text: string) {
  const sectionText = text
    .replace(/\u00a0/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .trim();
  const normalizedText = text
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalizedText) return undefined;

  const findValue = (patterns: RegExp[]) => {
    for (const pattern of patterns) {
      const match = normalizedText.match(pattern);
      if (match?.[1]) return match[1].replace(/\s+/g, " ").trim();
    }
    return undefined;
  };
  const findIndex = (labelPattern: string) => {
    const overallPattern = new RegExp(
      `\\b(?:overall|total)\\s+(${labelPattern})\\s*(?:\\([^)]*\\))?\\s*[:=-]?\\s*(\\d+(?:\\.\\d+)?)\\b(?!\\s*%)`,
      "i",
    );
    const overallMatch = normalizedText.match(overallPattern);
    if (overallMatch?.[1] && overallMatch[2]) {
      return { label: overallMatch[1], value: overallMatch[2] };
    }

    const generalPattern = new RegExp(
      `\\b(${labelPattern})\\s*(?:\\([^)]*\\))?\\s*[:=-]?\\s*(\\d+(?:\\.\\d+)?)\\b(?!\\s*%)`,
      "gi",
    );
    for (const match of normalizedText.matchAll(generalPattern)) {
      const prefix = normalizedText.slice(
        Math.max(0, match.index - 18),
        match.index,
      );
      // A positional or REM-only index is not the overall index.
      if (/supine|non[- ]?supine|\bN?REM\s*$/i.test(prefix)) continue;
      return { label: match[1], value: match[2] };
    }
    return undefined;
  };
  const findScoredIndex = (percent: string) => {
    const descriptor =
      "(?:oxygen\\s+desat(?:uration)?s?|desat(?:uration)?s?|criterion|criteria|rule|scoring|AASM\\s*[\\w.-]+|CMS)";
    const afterLabelPattern = new RegExp(
      `\\b(?:overall\\s+|total\\s+)?(p?AHI|REI)\\s*(?:[-–—:]\\s*)?(?:\\(\\s*)?${percent}\\s*%\\s*(?:${descriptor}\\s*)*\\)?(?:\\s*\\([^)]*\\))?\\s*[:=-]?\\s*(\\d+(?:\\.\\d+)?)\\b`,
      "i",
    );
    const afterLabelMatch = normalizedText.match(afterLabelPattern);
    if (afterLabelMatch?.[1] && afterLabelMatch[2]) {
      return { label: afterLabelMatch[1], value: afterLabelMatch[2] };
    }

    const beforeLabelPattern = new RegExp(
      `(?:\\(\\s*)?\\b${percent}\\s*%\\s*(?:${descriptor}\\s*)*\\)?\\s*(?:[-–—:]\\s*)?(p?AHI|REI)\\s*[:=-]?\\s*(\\d+(?:\\.\\d+)?)\\b`,
      "i",
    );
    const beforeLabelMatch = normalizedText.match(beforeLabelPattern);
    if (beforeLabelMatch?.[1] && beforeLabelMatch[2]) {
      return { label: beforeLabelMatch[1], value: beforeLabelMatch[2] };
    }
    return undefined;
  };

  const studyDate = findValue([
    /\b(?:Date of Study|Study Date|Recording Date)\s*[:=-]?\s*(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})\b/i,
  ]);
  const recordingTime = findValue([
    /\b(?:Total )?(?:Recording|Monitoring|Analysis|Sleep) Time\s*[:=-]?\s*(\d+(?:\.\d+)?\s*(?:hours?|hrs?|minutes?|mins?)(?:\s+\d+(?:\.\d+)?\s*(?:minutes?|mins?))?)/i,
  ]);
  const respiratoryIndex = findIndex("p?AHI|REI");
  const ahi3Percent = findScoredIndex("3");
  const ahi4Percent = findScoredIndex("4");
  const positionalIndices = normalizedText.matchAll(
    /\b(non[\s‐‑–—-]*)?supine\s+(p?AHI|REI)\s*(?:\([^)]*\))?\s*[:=-]?\s*(\d+(?:\.\d+)?)\b/gi,
  );
  const supineIndexMatch = Array.from(positionalIndices).find(match => !match[1]);
  const rdi = findValue([
    /\b(?:Overall\s+|Total\s+)?RDI\s*(?:\([^)]*\))?\s*[:=-]?\s*(\d+(?:\.\d+)?)\b/i,
  ]);
  const odi = findValue([
    /\b(?:Overall\s+|Total\s+)?(?:ODI|Oxygen Desaturation Index)\s*(?:\([^)]*\))?\s*[:=-]?\s*(\d+(?:\.\d+)?)\b/i,
  ]);
  const meanSpo2 = findValue([
    /\b(?:Mean|Average|Avg\.?)\s+(?:SpO2|Oxygen Saturation|SaO2)\s*[:=-]?\s*(\d+(?:\.\d+)?\s*%?)/i,
    /\b(?:SpO2|Oxygen Saturation|SaO2)\s+(?:Mean|Average|Avg\.?)\s*[:=-]?\s*(\d+(?:\.\d+)?\s*%?)/i,
  ]);
  const oxygenNadir = findValue([
    /\b(?:SpO[2₂]|Oxygen Saturation|SaO[2₂])\s*[:(]?\s*(?:Nadir|Lowest|Minimum|Min\.?)\s*\)?\s*[:=-]?\s*(\d+(?:\.\d+)?\s*%?)/i,
    /\b(?:Nadir|Lowest|Minimum|Min\.?)\s+(?:SpO[2₂]|Oxygen Saturation|SaO[2₂])\s*[:=-]?\s*(\d+(?:\.\d+)?\s*%?)/i,
  ]);
  const timeAtOrBelow88 = findValue([
    /\b(?:Time\s+)?(?:(?:at|below|under)\s*(?:<=?\s*)?|<=?\s*|≤\s*)88\s*%\s*[:=-]?\s*(\d+(?:\.\d+)?\s*(?:hours?|hrs?|minutes?|mins?|seconds?|secs?))/i,
    /\b(?:SpO2|Oxygen Saturation|SaO2)\s*(?:<=?|≤)\s*88\s*%\s*[:=-]?\s*(\d+(?:\.\d+)?\s*(?:hours?|hrs?|minutes?|mins?|seconds?|secs?))/i,
  ]);
  const impression = sectionText
    .match(
      /(?:^|\n)\s*(?:Impression|Interpretation|Diagnosis)\s*[:=-]?\s*([\s\S]*?)(?=\n\s*(?:(?:Recommendations?|Plan|Comments?|Notes?|Technique|Methodology|Report Status)\s*[:=-]|(?:Electronically\s+signed|Signed\s+by|Interpreting\s+Physician|Physician)\b)|$)/i,
    )?.[1]
    ?.split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n")
    .trim();
  const recommendations = sectionText
    .match(
      /(?:^|\n)\s*Recommendations?\s*[:=-]?\s*([\s\S]*?)(?=\n\s*(?:(?:Plan|Comments?|Notes?|Technique|Methodology|Report Status)\s*[:=-]|(?:Electronically\s+signed|Signed\s+by|Interpreting\s+Physician|Physician)\b)|$)/i,
    )?.[1]
    ?.split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n")
    .trim();

  if (
    !respiratoryIndex &&
    !ahi3Percent &&
    !ahi4Percent &&
    !supineIndexMatch &&
    !rdi &&
    !odi &&
    !oxygenNadir &&
    !meanSpo2 &&
    !timeAtOrBelow88 &&
    !impression &&
    !recommendations
  ) {
    return undefined;
  }

  const withPercent = (value: string) =>
    value.includes("%") ? value : `${value}%`;
  const lines: string[] = [];
  if (studyDate) lines.push(`HST date: ${studyDate}.`);
  if (recordingTime) lines.push(`Recording time: ${recordingTime}.`);
  const respiratoryParts = [
    ahi3Percent
      ? `${ahi3Percent.label.toUpperCase()} (3%) ${ahi3Percent.value} events/hour`
      : null,
    ahi4Percent
      ? `${ahi4Percent.label.toUpperCase()} (4%) ${ahi4Percent.value} events/hour`
      : null,
    !ahi3Percent && !ahi4Percent && respiratoryIndex
      ? `${respiratoryIndex.label.toUpperCase()} ${respiratoryIndex.value} events/hour`
      : null,
    supineIndexMatch
      ? `supine ${supineIndexMatch[2].toUpperCase()} ${supineIndexMatch[3]} events/hour`
      : null,
    rdi ? `RDI ${rdi} events/hour` : null,
    odi ? `ODI ${odi} events/hour` : null,
  ].filter((value): value is string => Boolean(value));
  if (respiratoryParts.length > 0) {
    lines.push(`Respiratory findings: ${respiratoryParts.join("; ")}.`);
  }
  const oxygenParts = [
    meanSpo2 ? `mean SpO2 ${withPercent(meanSpo2)}` : null,
    oxygenNadir ? `nadir ${withPercent(oxygenNadir)}` : null,
    timeAtOrBelow88 ? `<=88% for ${timeAtOrBelow88}` : null,
  ].filter((value): value is string => Boolean(value));
  if (oxygenParts.length > 0) lines.push(`Oximetry: ${oxygenParts.join("; ")}.`);
  if (impression) lines.push(`Impression: ${impression}`);
  if (recommendations) lines.push(`Recommendations: ${recommendations}`);
  return lines.join("\n");
}

const socialHeading = "(?:Patient reports the following social history|Social History|SHx)";
const intakeSectionLabels = [
  "(?:Past )?(?:Medical|Surgical) History", "PMHx?", "PSHx?", "Sleep Questionnaire",
  "Family (?:Medical )?History", "FHx?", "Patient has had a sleep study",
  "(?:Active |Current )?Medications", "(?:(?:Medication|Drug) )?Allergies", epworthHeading,
  "Weight Health", "Vitals", "Review of Systems", "Assessment", "Plan", "Recent Symptoms", "Objective",
  "Daytime (?:&|and) Nighttime Experiences(?: \\(PLATO\\))?", "Since Last Visit", "Therapy Usage",
].join("|");
const intakeHistoryEndLabels = [intakeSectionLabels, socialHeading].join("|");

function intakeSectionPattern(heading: string, endLabels: string, preamble = "") {
  // PDF.js may emit two labeled fields on one line, or put the heading on a line of its own.
  return new RegExp(
    String.raw`(?:\b(?:${heading})[ \t]*:|(?:^|\n)[ \t]*(?:${heading})[ \t]*(?=\r?\n))${preamble}([\s\S]*?)` +
    String.raw`(?=\n[ \t]*(?:${endLabels})[ \t]*(?::|\r?\n|$)|\s+(?:${endLabels})[ \t]*:|$)`, "i",
  );
}
const unrelatedAllergyHeadings = [
  "Immuni[sz]ations?(?: (?:history|record|administered))?", "Vaccinations?(?: history)?", "Vaccines?(?: administered)?",
  "(?:Active )?Problem List", "Diagnos(?:is|es)", "Procedures?", "Encounters?", "Laboratory Results", "Health Maintenance",
].join("|");
const allergySection = intakeSectionPattern("(?:(?:Medication|Drug) )?Allergies", [intakeHistoryEndLabels, unrelatedAllergyHeadings].join("|"),
  String.raw`(?:\s*The patient is allergic to the following medications[ \t]*:)?`);
// The form can put marital status and a second social-history question inside the same section.
const socialSection = intakeSectionPattern(socialHeading, intakeSectionLabels);
function intakeHistoryPattern(type: "medical" | "surgical", abbreviation: "PMH" | "PSH") {
  const label = `${type} history`;
  const preamble = type === "medical" ? "(?:past )?medical history" : "(?:(?:past )?surgical history|surgeries|surgical procedures)";
  return new RegExp(
    String.raw`(?:\b(?:past ${label}|${abbreviation}x?)[ \t]*:|(?:^|\n)[ \t]*(?:(?:past )?${label}|${abbreviation}x?)[ \t]*(?::|(?=\r?\n)))` +
    String.raw`(?:\s*The patient (?:has(?: had)?|reports) the following ${preamble}:)?([\s\S]*?)` +
    String.raw`(?=\n[ \t]*(?:${intakeHistoryEndLabels})\b|\s+\b(?:${intakeHistoryEndLabels})[ \t]*:|\s+Patient has had a sleep study\b|$)`,
    "i",
  );
}
const medicalHistorySection = intakeHistoryPattern("medical", "PMH");
const surgicalHistorySection = intakeHistoryPattern("surgical", "PSH");
const sleepSection = intakeSectionPattern("Sleep Questionnaire", intakeHistoryEndLabels);

export function extractSleepFormFields(text: string): PdfMeasurements {
  const fields: PdfMeasurements = {};
  const normalized = text.replace(/[\u00a0 \t]+/g, " ");
  const sleep = sleepSection.exec(normalized)?.[1]
    ?.split(/\r?\n/).map(line => line.trim()).filter(Boolean).join("\n");
  if (sleep) fields.sleepQuestionnaire = sleep;
  const ess = extractEpworth(normalized);
  if (ess) fields.ess = ess;
  return fields;
}

export function extractPdfMeasurements(text: string): PdfMeasurements {
  const normalizedText = text.replace(/\u00a0/g, " ").replace(/\s+/g, " ");
  const sectionText = text
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ");
  const findValue = (patterns: RegExp[]) => {
    for (const pattern of patterns) {
      const match = normalizedText.match(pattern);
      if (match?.[1]) return match[1].replace(/\s+/g, " ").trim();
    }
    return undefined;
  };
  const findSection = (pattern: RegExp) => {
    const match = sectionText.match(pattern);
    if (!match?.[1]) return undefined;
    return match[1]
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .join("\n")
      .trim();
  };
  const cleanMedicationListEnding = (value: string | undefined) => {
    if (!value) return undefined;
    const cleaned = value.replace(/(?:\s*[-:])+\s*$/, "").trim();
    return cleaned || undefined;
  };
  const dateOfBirth = extractPatientBirthDate(normalizedText);
  const gender = findValue([
    /\bGender\s*:\s*(Female|Male|Non[- ]?binary|Woman|Man|Other|Unknown|Prefer not to (?:answer|say)|Declined|[MFX])\b/i,
    /\bPatient Sex\s*:\s*(Female|Male|Other|Unknown|[MFX])\b/i,
  ]);
  const medications = findSection(
    /Active Medications:\s*(?:The patient is currently taking the following medications:\s*)?([\s\S]*?)\s*Medication Allergies:/i,
  );
  const weight = findValue([
    /\b(?:weight|wt)\b\s*[:=-]?\s*(\d{2,4}(?:\.\d+)?\s*(?:kg|kgs|kilograms|lb|lbs|pounds))\b/i,
    /\b(?:weight|wt)\b\s*[:=-]?\s*(\d{2,4}(?:\.\d+)?)\b/i,
  ]);

  return {
    dateOfBirth: dateOfBirth?.date,
    name: findValue([
      /\bName\s*:\s*([\s\S]{1,100}?)\s+Date of Birth\s*:/i,
      /\bPatient Name\s*:\s*([\s\S]{1,100}?)\s+(?:DOB|Gender)\s*:/i,
    ]),
    age:
      findValue([/\bPatient Age\s*:\s*(\d{1,3})\b/i]) ||
      dateOfBirth?.age,
    gender: gender?.toLowerCase(),
    height: findValue([
      /\b(?:height|ht)\b\s*[:=-]?\s*(\d{1,2}\s*(?:ft|feet|foot|')\s*\d{1,2}(?:\.\d+)?\s*(?:inches|inch|in|")?)/i,
      /\b(?:height|ht)\b\s*[:=-]?\s*(\d{2,3}(?:\.\d+)?\s*(?:cm|centimeters|inches|inch|in|"))/i,
      /\b(?:height|ht)\b\s*[:=-]?\s*(\d(?:\.\d{1,2})\s*(?:m|meters|metres))\b/i,
    ]),
    weight: formatImportedWeight(weight),
    bmi: findValue([
      /\b(?:body mass index|bmi)\b\s*[:=-]?\s*(\d{1,2}(?:\.\d+)?)\b/i,
    ]),
    meds: cleanMedicationListEnding(medications),
    allergies: findSection(allergySection) || undefined,
    pastMedicalHistory: findSection(medicalHistorySection) || undefined,
    pastSurgicalHistory: findSection(surgicalHistorySection) || undefined,
    ...extractSleepFormFields(sectionText),
    familyHistory: findSection(
      /Family History:\s*([\s\S]*?)\s*Patient has had a sleep study/i,
    ),
    socialHistory: findSection(socialSection) || undefined,
  };
}

export function resolveMeasurementTokens(
  content: string,
  measurements: PdfMeasurements | null,
  forHtml = false,
) {
  if (!measurements) return content;
  const values = new Map(Object.entries(measurements).map(([key, value]) => [key.toLowerCase(), value]));
  return content.replace(/\.([a-z]+)\b/gi, (token, field: string) => {
    if (!pdfFieldTokens.some(allowed => allowed === token.toLowerCase())) return token;
    const value = values.get(field.toLowerCase());
    if (!value) return token;
    return forHtml ? plainTextToHtml(value) : value;
  });
}
