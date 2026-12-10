import type { PdfMeasurements } from "./types";
import { normalizePatientName, patientNamesMatch } from "./pdf";

/** A generation belongs to one note. Async work must present its generation. */
export class EncounterSession {
  private generation = 0;
  get current() { return this.generation; }
  invalidate() { return ++this.generation; }
  accepts(generation: number) { return generation === this.generation; }
}

export function mergePatientMeasurements(
  current: PdfMeasurements | null,
  incoming: PdfMeasurements,
  kind: "intake" | "cpap" | "hst" | "referral" | "context",
): PdfMeasurements {
  if (kind === "cpap") {
    const next = { ...current };
    for (const field of ["cpap", "ess", "sleepQuestionnaire"] as const) {
      if (incoming[field]) next[field] = incoming[field];
    }
    return next;
  }
  if (kind === "referral") {
    if (!incoming.name) return { ...current, ...incoming, name: current?.name };
    if (current && !current.name) throw new Error("The current report has no patient name. Import a named intake or start a new note for this referral.");
    if (isDifferentPatient(current, incoming)) throw new Error("Patient identity mismatch. Check the referral name and date of birth.");
    return { ...current, ...incoming, name: current?.name || incoming.name };
  }
  if (!incoming.name?.trim()) throw new Error("A patient name is required before importing.");
  if (kind === "context") {
    // A context sheet adds to the same patient's imports and starts over for anyone else.
    if (!current?.name || isDifferentPatient(current, incoming)) return { ...incoming };
    const next = { ...current };
    for (const [field, value] of Object.entries(incoming) as [keyof PdfMeasurements, string | undefined][]) {
      if (value && field !== "name") next[field] = value;
    }
    return next;
  }
  if (kind === "intake") {
    // Intake establishes the patient and clears all previously associated reports.
    const next = { ...incoming, cpap: undefined, hst: undefined };
    if (current?.name && !isDifferentPatient(current, incoming)) {
      next.dateOfBirth ??= current.dateOfBirth;
      if (normalizePatientName(current.name).suffix && !normalizePatientName(incoming.name).suffix) next.name = current.name;
    }
    return next;
  }
  if (!current?.name) throw new Error("Import the current intake PDF first.");
  if (isDifferentPatient(current, incoming)) {
    throw new Error("Patient identity mismatch — report was not imported.");
  }
  return { ...current, [kind]: incoming[kind] };
}

export function isDifferentPatient(current: PdfMeasurements | null, incoming: PdfMeasurements) {
  if (!current?.name || !incoming.name) return false;
  return !patientNamesMatch(current.name, incoming.name) ||
    Boolean(current.dateOfBirth && incoming.dateOfBirth && current.dateOfBirth !== incoming.dateOfBirth);
}

export type ImportSnapshot = {
  generation: number;
  before: { text: string; html: string; measurements: PdfMeasurements | null };
  afterHtml: string;
};

export function canUndoImport(snapshot: ImportSnapshot | null, generation: number, html: string) {
  return Boolean(snapshot && snapshot.generation === generation && snapshot.afterHtml === html);
}
