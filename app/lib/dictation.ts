import type { VocabularyItem } from "./types";

const spokenNumbers = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight",
  "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen",
  "sixteen", "seventeen", "eighteen", "nineteen",
];
const spokenTens = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const spokenNumberPattern = `(?:${spokenTens.join("|")})(?:[ -](?:${spokenNumbers.slice(1, 10).join("|")}))?|${spokenNumbers.join("|")}`;
const pressurePairPattern = new RegExp(
  `\\b(\\d+(?:\\.\\d+)?|${spokenNumberPattern})[ \\t]+(?:over|(?:forward[ \\t]+)?slash|divided[ \\t]+by)[ \\t]+(\\d+(?:\\.\\d+)?|${spokenNumberPattern})\\b`,
  "gi",
);

function formatSpokenNumber(value: string) {
  if (/^\d/.test(value)) return value;
  const [first, second] = value.toLowerCase().split(/[ -]/);
  const smallNumber = spokenNumbers.indexOf(first);
  return String(smallNumber >= 0
    ? smallNumber
    : (spokenTens.indexOf(first) + 2) * 10 + (second ? spokenNumbers.indexOf(second) : 0));
}

export function normalizeSpokenDecimals(text: string) {
  const digit = `(?:\\d+|${spokenNumbers.slice(0, 10).join("|")})`;
  const decimal = new RegExp(`\\b(\\d+|${spokenNumberPattern})[ \\t]+point[ \\t]+(${digit}(?:[ \\t]+${digit})*)\\b`, "gi");
  return text.replace(decimal, (_, integer: string, fraction: string) =>
    `${formatSpokenNumber(integer)}.${fraction.split(/[ \t]+/).map(formatSpokenNumber).join("")}`,
  );
}

// Bracketed commands stay explicit. Unbracketed "colon" and "period" can
// also be ordinary clinical nouns in the same sentence as a command.
export function isClinicalPunctuationWord(word: string, before: string, after: string) {
  if (word.toLowerCase() === "colon") {
    return /\b(?:the|of|in|sigmoid|ascending|descending|transverse|proximal|distal|entire|normal|inflamed|perforated|right|left)\s+$/i.test(before)
      || /^\s+(?:cancer|carcinoma|adenocarcinoma|polyp[s]?|mass|resection|surgery|screening|biopsy|obstruction|perforation|disease)\b/i.test(after);
  }
  if (word.toLowerCase() === "period") {
    return /\b(?:a|an|the|this|that|each|menstrual|sleep|trial|time|washout|observation|monitoring|reporting|compliance|latency|recovery|postoperative|postpartum|refractory|incubation|prolonged|extended|brief|short|long|\d+[ -](?:day|week|month|year))\s+$/i.test(before)
      || /^\s+of\b/i.test(after);
  }
  return false;
}

export function applySpokenPunctuation(text: string, capitalizeStart = true) {
  const punctuatedText = normalizeDictationPunctuation(
    text.trim()
      .replace(pressurePairPattern, (_, first: string, second: string) =>
        `${formatSpokenNumber(first)}/${formatSpokenNumber(second)}`,
      )
      .replace(
        /\btranscription\s+by\s+eso\s+translation(?:\s+by)?(?:\s*[—–-])?/gi,
        " ",
      )
      .replace(/(^|\s)uh+(?:\s*[,;])?(?=\s|$)/gi, "$1")
      .replace(
        /[\[\(\{]\s*(new paragraph|new line|question mark|exclamation (?:mark|point)|semicolon|colon|comma|period|full stop)\s*[\]\)\}]/gi,
        (_, command: string) => {
          const replacements: Record<string, string> = {
            "new paragraph": "\n\n",
            "new line": "\n",
            "question mark": "?",
            "exclamation mark": "!",
            "exclamation point": "!",
            semicolon: ";",
            colon: ":",
            comma: ",",
            period: ".",
            "full stop": ".",
          };
          return replacements[command.toLowerCase()] || command;
        },
      )
      .replace(/[\[\(\{]\s*([,.;:?!])\s*[\]\)\}]/g, "$1")
      .replace(/\bnew paragraph\b/gi, "\n\n")
      .replace(/\bnew line\b/gi, "\n")
      .replace(/\bquestion mark\b/gi, "?")
      .replace(/\bexclamation (?:mark|point)\b/gi, "!")
      .replace(/\bsemicolon\b/gi, ";")
      .replace(/\b(colon|period)\b/gi, (word, _match, offset, source) => {
        if (isClinicalPunctuationWord(word, source.slice(0, offset), source.slice(offset + word.length))) return word;
        return word.toLowerCase() === "colon" ? ":" : ".";
      })
      .replace(/\bcomma\b/gi, ",")
      .replace(/\bfull stop\b/gi, "."),
  );

  const sentenceFormattedText = punctuatedText
    .replace(
      /([.!?]\s+|\n+)([a-z])/g,
      (_, prefix: string, letter: string) =>
        `${prefix}${letter.toUpperCase()}`,
    )
    .replace(
      /(,\s+)([A-Z])(?=[a-z])/g,
      (_, prefix: string, letter: string) =>
        `${prefix}${letter.toLowerCase()}`,
    );
  return capitalizeStart
    ? sentenceFormattedText.replace(/^([a-z])/, (letter) =>
        letter.toUpperCase(),
      )
    : sentenceFormattedText.replace(
        /^([A-Z])(?=[a-z])/,
        (letter) => letter.toLocaleLowerCase(),
      );
}

export function normalizeDictationPunctuation(text: string) {
  return text
    .replace(/(?:,\s*){2,}/g, ", ")
    .replace(/,\s*(\.(?!\d)|[!?;:])/g, "$1")
    .replace(/([.!?;:])\s*,/g, "$1")
    .replace(/([.!?;:])(?:\s*\1)+/g, "$1")
    .replace(/[ \t]+([,.;:?!])/g, (match, mark, offset, source) =>
      mark === "." && /\d/.test(source[offset + match.length] || "") ? match : mark,
    )
    .replace(/([,.;:?!])(?=[a-zA-Z0-9])/g, (mark, _group, offset, source) =>
      (mark === "," && /\d/.test(source[offset - 1] || "") && /^\d{3}\b/.test(source.slice(offset + 1))) ||
      (mark === "." || mark === ":") && /\d/.test(source[offset + 1]) &&
        (mark === "." ? offset === 0 || !/[a-zA-Z]/.test(source[offset - 1]) : /\d/.test(source[offset - 1]))
        ? mark
        : `${mark} `,
    )
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/^[ \t]+|[ \t]+$/g, "");
}

export function applyVocabularyCorrections(
  text: string,
  vocabulary: VocabularyItem[],
) {
  return [...vocabulary]
    .sort((left, right) => right.heard.length - left.heard.length)
    .reduce((correctedText, item) => {
      const heard = item.heard.trim();
      const replacement = item.replacement.trim();
      if (!heard || !replacement) return correctedText;
      const escapedHeard = heard.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return correctedText.replace(
        new RegExp(`\\b${escapedHeard}\\b`, "gi"),
        replacement,
      );
    }, text);
}

export function formatDuration(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function resampleAudio(
  input: Float32Array,
  sourceRate: number,
  targetRate = 16000,
) {
  if (sourceRate === targetRate) return input;
  const ratio = sourceRate / targetRate;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outputLength);
  for (let outputIndex = 0; outputIndex < outputLength; outputIndex += 1) {
    const sourceStart = Math.floor(outputIndex * ratio);
    const sourceEnd = Math.min(
      input.length,
      Math.max(sourceStart + 1, Math.floor((outputIndex + 1) * ratio)),
    );
    let total = 0;
    for (
      let sourceIndex = sourceStart;
      sourceIndex < sourceEnd;
      sourceIndex += 1
    ) {
      total += input[sourceIndex];
    }
    output[outputIndex] = total / (sourceEnd - sourceStart);
  }
  return output;
}

export function encodePcm16Wav(audio: Float32Array, sampleRate = 16000) {
  const buffer = new ArrayBuffer(44 + audio.length * 2);
  const view = new DataView(buffer);
  const writeText = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index));
    }
  };

  writeText(0, "RIFF");
  view.setUint32(4, 36 + audio.length * 2, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, audio.length * 2, true);

  for (let index = 0; index < audio.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, audio[index]));
    view.setInt16(
      44 + index * 2,
      sample < 0 ? sample * 0x8000 : sample * 0x7fff,
      true,
    );
  }
  return buffer;
}

export function cleanWhisperTranscript(text: string, preserveDictatedMarks = false) {
  const cleaned = text
    .replace(
      /[\[(]\s*(?:silence|blank audio|no speech|noise|music|inaudible|clapping|applause|clicking|clicing|typing|sighing|scoffs?|whooshing|whoosing|coughs?|sh+h+)\s*[\])]/gi,
      " ",
    )
    .replace(/\bsh+h+\b[.!?,]*/gi, " ")
    .replace(
      /\s*(?:thank you(?:\s+for\s+(?:watching|listening))?|thanks\s+for\s+(?:watching|listening))[.!?]*\s*$/gi,
      " ",
    )
    .replace(
      /\b(?:subtitles?|captions?)\s+(?:by|provided\s+by)\s+(?:the\s+)?amara(?:\.org|\s+org)?(?:\s+community)?\b/gi,
      " ",
    )
    .replace(
      /\b(?:subtitles?|captions?)\s+(?:by|provided\s+by)\s+gettranscribed(?:\.com|\s+com)?\b/gi,
      " ",
    )
    .replace(
      /\btranscription\s+by\s+eso\s+translation(?:\s+by)?(?:\s*[—–-])?/gi,
      " ",
    )
    .replace(
      /\b(?:transcription|transcribed|subtitles?|captions?)\s+(?:by|provided\s+by)\s+(?:castingwords(?:\.com|\s+com)?|eso\s+translation)\b(?:\s+by\s*[—–-]?)?/gi,
      " ",
    )
    // Keep numeric decimals (including .5) and ratios/times such as 1:2.
    .replace(/[.!?;:]/g, (mark, offset, source) =>
      (mark === "." && preserveDictatedMarks) ||
      (mark === "." && /\d/.test(source[offset + 1] || "") &&
        (offset === 0 || !/[a-zA-Z]/.test(source[offset - 1]))) ||
      (mark === ":" && /\d/.test(source[offset - 1] || "") && /\d/.test(source[offset + 1] || ""))
        ? mark
        : " ",
    )
    .replace(/(?:\s*,\s*){2,}/g, ", ")
    .replace(/\s*,\s*/g, (mark, offset, source) => {
      if (preserveDictatedMarks) return mark;
      if (mark === "," && /\d/.test(source[offset - 1] || "") && /^\d{3}\b/.test(source.slice(offset + 1))) return ",";
      return ", ";
    })
    .replace(/,\s*$/g, preserveDictatedMarks ? "," : "")
    .replace(/\s+/g, " ")
    .trim();
  return collapseRepeatedWhisperPhrases(cleaned);
}

export function collapseRepeatedWhisperPhrases(text: string) {
  const words = text.split(/\s+/).filter(Boolean);
  const collapsed: string[] = [];
  let index = 0;

  while (index < words.length) {
    let repeatedPhraseLength = 0;
    let repeatedPhraseCount = 0;
    const maxPhraseLength = Math.min(5, Math.floor((words.length - index) / 3));

    for (let phraseLength = 1; phraseLength <= maxPhraseLength; phraseLength += 1) {
      const phrase = words
        .slice(index, index + phraseLength)
        .map((word) => word.toLocaleLowerCase());
      let repeatCount = 1;

      while (index + (repeatCount + 1) * phraseLength <= words.length) {
        const candidate = words
          .slice(
            index + repeatCount * phraseLength,
            index + (repeatCount + 1) * phraseLength,
          )
          .map((word) => word.toLocaleLowerCase());
        if (!candidate.every((word, wordIndex) => word === phrase[wordIndex])) {
          break;
        }
        repeatCount += 1;
      }

      if (repeatCount >= 3) {
        repeatedPhraseLength = phraseLength;
        repeatedPhraseCount = repeatCount;
        break;
      }
    }

    if (repeatedPhraseCount >= 3) {
      collapsed.push(...words.slice(index, index + repeatedPhraseLength));
      index += repeatedPhraseLength * repeatedPhraseCount;
    } else {
      collapsed.push(words[index]);
      index += 1;
    }
  }

  return collapsed.join(" ");
}
