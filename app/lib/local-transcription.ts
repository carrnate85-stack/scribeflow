import type { DictationEngine, VocabularyItem } from "./types";
import { cleanWhisperTranscript, isClinicalPunctuationWord, normalizeSpokenDecimals } from "./dictation";

export function cleanLocalTranscript(text: string, engine: DictationEngine) {
  if (engine !== "gpt-transcribe") return cleanWhisperTranscript(text);
  const normalized = normalizeSpokenDecimals(text)
    .replace(/\b(?:bi[ -]?pap)\b/gi, "BiPAP")
    .replace(/\b(on|using|use|start|continue|change|prescribe|increase|decrease|titrate|switch to)\s+by[ -]pap\b/gi, "$1 BiPAP")
    .replace(/\bcpap\b/gi, "CPAP")
    .replace(/\bahi\b/gi, "AHI");
  // Some responses contain both the spoken command and an automatic mark.
  const commands = normalized.replace(
    /(?:[,.][ \t]*)?(?:\[(comma|period|full stop)\]|\b(comma|period|full stop)\b)(?:[ \t]*[,.](?!\d))*/gi,
    (match, bracketed: string, spoken: string, offset: number, source: string) => {
      if (spoken && isClinicalPunctuationWord(spoken, source.slice(0, offset), source.slice(offset + match.length))) return match;
      return bracketed ? ` [${bracketed}] ` : ` ${spoken} `;
    },
  );
  return cleanWhisperTranscript(commands, true);
}

// Modest acoustic hints, not medication spell-correction or substitutions.
const sleepVocabulary = ["bipap", "cpap", "ahi", "modafinil", "armodafinil", "solriamfetol", "pitolisant", "sodium oxybate", "polysomnography"];

export function configureLocalTranscription(form: FormData, engine: DictationEngine, vocabulary: VocabularyItem[]) {
  if (engine !== "gpt-transcribe") return "http://127.0.0.1:43112/inference";
  for (const key of [...form.keys()]) {
    if (key !== "file") form.delete(key);
  }
  const terms = vocabulary.map(item => item.replacement.trim().toLowerCase());
  for (const term of [...new Set([...terms, ...sleepVocabulary])].filter(Boolean).slice(0, 80)) {
    form.append("keywords[]", term);
  }
  return "http://127.0.0.1:43111/gpt/transcribe";
}
