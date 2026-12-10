import { extractReferral, referralLabels } from "./referral";
import { conciseEntry } from "./referral-summary";

type Section = keyof typeof referralLabels;
// Keep clear kinship, prospective plans and medication status attached to the source wording.
function sectionFor(sentence: string, suggested: string): Section | undefined {
  if (/\b(?:please schedule|consider|may need|might need|plan(?:ned|s)? to|scheduled for|recommend(?:ed)?|rule out|evaluate for|possible|suspected)\b/i.test(sentence)) return;
  if (/^(?:(?:his|her|their|the patient's|patient's|maternal|paternal)\s+)?(?:mother|father|brother|sister|grandmother|grandfather|parents?)\s+(?:had|has|have|died|was diagnosed|suffers?|underwent)\b/i.test(sentence)) return "familyHistory";
  if (/\b(?:presents? with|complains? of|reports? (?:daytime sleepiness|fatigue|snoring|pain))\b/i.test(sentence)) return;
  if (!Object.hasOwn(referralLabels, suggested) || suggested === "ess" || suggested === "sleepQuestionnaire") return;
  if (suggested === "pastMedicalHistory" && !/\b(?:diagnos(?:is|es|ed)|history of|known to have|has had|has longstanding|has chronic|treated for|suffers from|has (?:a |an )?(?:history|[\w-]*(?:itis|osis|emia|pathy)|diabetes|asthma|hypertension|sleep apn[eo]+a))\b/i.test(sentence)) return;
  if (suggested === "pastSurgicalHistory" && !/\b(?:underwent|had|previous|prior|history|status post|s\/p|performed|removed|resected)\b|ectomy\b|plasty\b/i.test(sentence)) return;
  if (suggested === "meds" && !/\b(?:takes?|taking|stopped|discontinued|started|prescribed|tablet|capsule|mg|mcg|insulin)\b/i.test(sentence)) return;
  if (suggested === "allergies" && !/allerg|intoleran|adverse|reaction|rash|hives|anaphyla|swelling/i.test(sentence)) return;
  if (suggested === "familyHistory" && !/\b(?:family|relative|mother|father|parent|sister|brother|sibling|grandparent|grandmother|grandfather|aunt|uncle|son|daughter)s?\b/i.test(sentence)) return;
  if (suggested === "socialHistory" && !/smok|tobacco|nicotine|alcohol|beer|wine|drink|drank|vaping|vapes|pack.year|marijuana|cannabis|substance|illicit|recreational|lives|living|alone|work|retired|unemployed|occupation|married|divorced|widowed/i.test(sentence)) return;
  return suggested as Section;
}

async function askLocalParser(line: string, signal: AbortSignal, focus?: "pastMedicalHistory" | "pastSurgicalHistory") {
  signal.throwIfAborted();
  const response = await fetch("http://127.0.0.1:43111/referral/classify", {
    method: "POST", redirect: "error", credentials: "omit", cache: "no-store",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ line, focus }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(100000)]),
  });
  const data = await response.json() as { label?: string; phrases?: string[]; error?: string };
  if (!response.ok) throw new Error(data.error || "Local Smart Referral failed. The original PDF was kept.");
  return data;
}

export async function extractSmartReferral(text: string, signal: AbortSignal, progress: (message: string) => void) {
  const excerpts: string[] = [];
  const result = extractReferral(text, excerpts);
  const unique = [...new Set(excerpts)];
  for (const [index, line] of unique.entries()) {
    signal.throwIfAborted();
    progress(`Reading referral locally · passage ${index + 1} of ${unique.length}`);
    const data = await askLocalParser(line, signal);
    if (typeof data.label !== "string") throw new Error("Local Smart Referral failed. The original PDF was kept.");
    const field = sectionFor(line, data.label);
    if (field && !result[field]?.split("\n").includes(line)) result[field] = result[field] ? result[field] + "\n" + line : line;
  }
  for (const field of ["pastMedicalHistory", "pastSurgicalHistory"] as const) {
    if (!result[field]) continue;
    const compact: string[] = [];
    for (const raw of result[field].split("\n")) {
      const line = conciseEntry(field, raw);
      if (!line) continue;
      // Keep scope intact when cutting a phrase could reverse or misattribute it.
      if (line.length < 95 || /\b(?:no|not|without|denies|denied|negative|suspected|possible|resolved|remission|rule[ds]? out|family|mother|father|brother|sister|planned|scheduled|may|might|if)\b/i.test(line)) {
        compact.push(line);
        continue;
      }
      progress("Extracting documented diagnoses and procedures locally…");
      const { phrases } = await askLocalParser(line, signal, field);
      if (!Array.isArray(phrases)) throw new Error("Local summary could not be verified. The original PDF was kept.");
      const priorCount = compact.length;
      for (const phrase of phrases) {
        if (typeof phrase !== "string" || !phrase.trim()) continue;
        const index = line.toLowerCase().indexOf(phrase.toLowerCase());
        if (index >= 0 && !/[\p{L}\d]/u.test(line[index - 1] || "") && !/[\p{L}\d]/u.test(line[index + phrase.length] || "")) compact.push(line.slice(index, index + phrase.length));
      }
      if (phrases.length && compact.length === priorCount) compact.push(line);
    }
    result[field] = compact.join("\n") || undefined;
  }
  if (!(Object.keys(referralLabels) as Section[]).some(field => result[field])) throw new Error("No supported clinical history was found. The original PDF was kept.");
  return result;
}
