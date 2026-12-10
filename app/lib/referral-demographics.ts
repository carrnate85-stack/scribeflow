import { parseBirthDate, patientNamesMatch } from "./pdf";
import type { PdfMeasurements } from "./types";

const label = /(?:^|[\s|;,]+)(patient(?:['’]s)? name|patient|name|patient age|age|gender identity|patient gender|sex\/gender|gender|date of birth|dob|patient sex|sex|patient id|mrn|medical record number|address|phone|fax)\s*:\s*/gi;
const genderCodes: Record<string, string> = { m: "male", f: "female" };

// Read patient header rows only. Conflicting values stay unresolved.
export function referralDemographics(rows: string[]): Pick<PdfMeasurements, "name" | "age" | "gender" | "dateOfBirth"> {
  const result: Pick<PdfMeasurements, "name" | "age" | "gender" | "dateOfBirth"> = {};
  const ages = new Set<string>(), birthAges = new Set<string>(), genders = new Set<string>();
  for (const row of rows) {
    const matches = [...row.matchAll(label)];
    for (const [i, match] of matches.entries()) {
      const key = match[1].toLowerCase();
      const value = row.slice(match.index! + match[0].length, matches[i + 1]?.index ?? row.length).trim();
      if (/^(?:patient(?:['’]s)? name|patient|name)$/.test(key)) {
        if (!/^[\p{L}][\p{L}\p{M} .,'’-]{1,99}$/u.test(value) || value.split(/[ ,]+/).filter(Boolean).length < 2 ||
            /^(?:not (?:available|provided|listed|known)|name (?:unavailable|unknown|withheld))$/i.test(value)) continue;
        if (result.name && !patientNamesMatch(result.name, value)) throw new Error("Multiple patient names found. Choose a referral for one patient.");
        result.name = value;
      } else if (key.endsWith("age")) {
        const age = /^(\d{1,3})(?:\s*(?:y(?:ears?|rs?)?\.?|y\/o))?$/i.exec(value);
        if (age && Number(age[1]) <= 130) ages.add(String(Number(age[1])));
        if (/^\d{1,2}\s+(?:months?|weeks?|days?)$/i.test(value)) ages.add(value.toLowerCase());
      } else if (key === "dob" || key === "date of birth") {
        const date = parseBirthDate(value);
        if (date) {
          if (result.dateOfBirth && result.dateOfBirth !== date.date) throw new Error("Multiple patient dates of birth found. Choose a referral for one patient.");
          result.dateOfBirth = date.date;
          birthAges.add(date.age);
        }
      } else if (key.includes("gender") && /^[\p{L}][\p{L} -]{0,39}$/u.test(value)) {
        const gender = value.toLowerCase();
        genders.add(genderCodes[gender] ?? gender);
      }
    }
  }
  const ageValues = ages.size ? ages : birthAges;
  if (ageValues.size === 1) result.age = [...ageValues][0];
  if (genders.size === 1) result.gender = [...genders][0];
  return result;
}
