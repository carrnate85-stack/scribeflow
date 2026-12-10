import type { Template, Quicktext, VocabularyItem, TemplateVaultPayload, WritingToolsVaultPayload, DockPosition } from "./types";

export const starterTemplates: Template[] = [
  {
    id: "soap",
    name: "SOAP Note",
    type: "Primary care",
    description: "Structured note for a problem-focused visit",
    content: `SUBJECTIVE
Chief complaint: [Chief complaint]

History of present illness:
[HPI]

Review of systems:
[Pertinent review of systems]

OBJECTIVE
Vital signs: [Vitals]

Physical examination:
[Exam findings]

ASSESSMENT
1. [Primary diagnosis]

PLAN
1. [Treatment and follow-up plan]
`,
  },
  {
    id: "followup",
    name: "Follow-up",
    type: "Established patient",
    description: "Interval history, response, and next steps",
    content: `FOLLOW-UP NOTE

Reason for visit:
[Reason for follow-up]

Interval history:
[Changes since last visit]

Medication response / adherence:
[Response and adherence]

Focused examination:
[Pertinent findings]

Assessment:
[Current clinical assessment]

Plan:
[Medication, testing, counseling, and follow-up]
`,
  },
  {
    id: "consult",
    name: "Consultation",
    type: "Specialty",
    description: "Comprehensive consult with recommendations",
    content: `CONSULTATION NOTE

Reason for consultation:
[Consult question]

History:
[Relevant history]

Prior evaluation:
[Imaging, labs, and treatments]

Examination:
[Pertinent examination]

Impression:
[Clinical impression]

Recommendations:
1. [Recommendation]
2. [Follow-up]
`,
  },
  {
    id: "procedure",
    name: "Procedure Note",
    type: "Procedure",
    description: "Consent, technique, findings, and disposition",
    content: `PROCEDURE NOTE

Procedure: [Procedure name]
Indication: [Indication]

Consent:
The risks, benefits, and alternatives were discussed. Informed consent was obtained.

Technique:
[Technique and equipment]

Findings:
[Findings]

Complications: None immediate.
Estimated blood loss: [Amount]

Disposition:
[Post-procedure condition and instructions]
`,
  },
];

export const starterQuicktexts: Quicktext[] = [
  {
    id: "normal-exam",
    shortcut: ".normalexam",
    title: "Normal exam",
    category: "Exam",
    content:
      "General: Alert, well appearing, and in no acute distress.\nCardiovascular: Regular rate and rhythm. No murmurs, rubs, or gallops.\nRespiratory: Clear to auscultation bilaterally. Normal work of breathing.\nAbdomen: Soft, non-tender, and non-distended.\nNeurologic: Alert and oriented. No focal deficits.",
  },
  {
    id: "ros-negative",
    shortcut: ".rosneg",
    title: "Negative review of systems",
    category: "ROS",
    content:
      "Review of systems is negative except as documented in the history of present illness.",
  },
  {
    id: "counsel",
    shortcut: ".counsel",
    title: "Counseling",
    category: "Plan",
    content:
      "The diagnosis, expected course, treatment options, and return precautions were reviewed with the patient. Questions were answered, and the patient expressed understanding of the plan.",
  },
  {
    id: "return",
    shortcut: ".return",
    title: "Return precautions",
    category: "Plan",
    content:
      "The patient was advised to seek urgent care for new or worsening symptoms and to return as scheduled, or sooner if concerns arise.",
  },
  {
    id: "medreview",
    shortcut: ".medreview",
    title: "Medication review",
    category: "Medication",
    content:
      "Medication reconciliation was completed. Indications, dosing, adherence, and potential adverse effects were reviewed.",
  },
];

export const storageKeys = {
  quicktexts: "scribe-quicktexts-v1",
  templates: "scribe-templates-v1",
  templatesBackup: "scribe-templates-backup-v1",
  templatesUpdatedAt: "scribe-templates-updated-v1",
  vocabulary: "scribe-vocabulary-v1",
  writingToolsUpdatedAt: "scribe-writing-tools-updated-v1",
  speechPackReady: "scribe-speech-pack-ready-v1",
  dictationEngine: "scribe-dictation-engine-v1",
  gptPermission: "scribe-allow-gpt-transcribe-v1",
  gptReferralPermission: "scribe-allow-gpt-referral-v1",
  microphoneId: "scribe-microphone-id-v1",
  dictationDockCollapsed: "scribe-dictation-dock-collapsed-v1",
  dictationDockPosition: "scribe-dictation-dock-position-v1",
};

export const legacyPatientDataStorageKeys = [
  "scribe-note-v1",
  "scribe-note-html-v1",
  "scribe-title-v1",
];

export function parseDockPosition(value: string | null): DockPosition | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<DockPosition>;
    if (!Number.isFinite(parsed.x) || !Number.isFinite(parsed.y)) return null;
    return { x: Number(parsed.x), y: Number(parsed.y) };
  } catch {
    return null;
  }
}

export function parseStoredTemplates(value: string | null): Template[] | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (
      !Array.isArray(parsed) ||
      !parsed.every((template) => {
        if (!template || typeof template !== "object") return false;
        const candidate = template as Partial<Template>;
        return (
          typeof candidate.id === "string" &&
          typeof candidate.name === "string" &&
          typeof candidate.type === "string" &&
          typeof candidate.description === "string" &&
          typeof candidate.content === "string" &&
          (candidate.contentHtml === undefined ||
            typeof candidate.contentHtml === "string")
        );
      })
    ) {
      return null;
    }
    return parsed as Template[];
  } catch {
    return null;
  }
}

export function parseTemplateVaultPayload(
  value: string | null,
): TemplateVaultPayload | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<TemplateVaultPayload>;
    const templates = Array.isArray(parsed.templates)
      ? parseStoredTemplates(JSON.stringify(parsed.templates))
      : null;
    if (
      parsed.version !== 1 ||
      typeof parsed.updatedAt !== "number" ||
      !Number.isFinite(parsed.updatedAt) ||
      !templates
    ) {
      return null;
    }
    return {
      version: 1,
      updatedAt: parsed.updatedAt,
      lastWriter:
        typeof parsed.lastWriter === "string" ? parsed.lastWriter : undefined,
      templates,
    };
  } catch {
    return null;
  }
}

export function parseStoredQuicktexts(value: string | null): Quicktext[] | null {
  if (value === null) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (
      !Array.isArray(parsed) ||
      !parsed.every((item) => {
        if (!item || typeof item !== "object") return false;
        const candidate = item as Partial<Quicktext>;
        return (
          typeof candidate.id === "string" &&
          typeof candidate.shortcut === "string" &&
          typeof candidate.title === "string" &&
          typeof candidate.content === "string" &&
          typeof candidate.category === "string"
        );
      })
    ) {
      return null;
    }
    return parsed as Quicktext[];
  } catch {
    return null;
  }
}

export function parseStoredVocabulary(value: string | null): VocabularyItem[] | null {
  if (value === null) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (
      !Array.isArray(parsed) ||
      !parsed.every((item) => {
        if (!item || typeof item !== "object") return false;
        const candidate = item as Partial<VocabularyItem>;
        return (
          typeof candidate.id === "string" &&
          typeof candidate.heard === "string" &&
          typeof candidate.replacement === "string"
        );
      })
    ) {
      return null;
    }
    return parsed as VocabularyItem[];
  } catch {
    return null;
  }
}

export function parseWritingToolsVaultPayload(
  value: string | null,
): WritingToolsVaultPayload | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<WritingToolsVaultPayload>;
    const quicktexts = Array.isArray(parsed.quicktexts)
      ? parseStoredQuicktexts(JSON.stringify(parsed.quicktexts))
      : null;
    const vocabulary = Array.isArray(parsed.vocabulary)
      ? parseStoredVocabulary(JSON.stringify(parsed.vocabulary))
      : null;
    if (
      parsed.version !== 1 ||
      typeof parsed.updatedAt !== "number" ||
      !Number.isFinite(parsed.updatedAt) ||
      !quicktexts ||
      !vocabulary
    ) {
      return null;
    }
    return {
      version: 1,
      updatedAt: parsed.updatedAt,
      lastWriter:
        typeof parsed.lastWriter === "string" ? parsed.lastWriter : undefined,
      quicktexts,
      vocabulary,
    };
  } catch {
    return null;
  }
}

export function mergeWritingToolsForMigration(
  diskPayload: WritingToolsVaultPayload,
  browserPayload: WritingToolsVaultPayload,
): WritingToolsVaultPayload {
  const quicktexts = new Map<string, Quicktext>();
  diskPayload.quicktexts.forEach((item) =>
    quicktexts.set(item.shortcut.trim().toLowerCase(), item),
  );
  browserPayload.quicktexts.forEach((item) =>
    quicktexts.set(item.shortcut.trim().toLowerCase(), item),
  );

  const vocabulary = new Map<string, VocabularyItem>();
  diskPayload.vocabulary.forEach((item) =>
    vocabulary.set(item.heard.trim().toLowerCase(), item),
  );
  browserPayload.vocabulary.forEach((item) =>
    vocabulary.set(item.heard.trim().toLowerCase(), item),
  );

  return {
    version: 1,
    updatedAt: Math.max(Date.now(), diskPayload.updatedAt + 1),
    quicktexts: Array.from(quicktexts.values()),
    vocabulary: Array.from(vocabulary.values()),
  };
}

export function formatSyncTime(value: number | null | undefined) {
  if (!value) return "Not synced yet";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

