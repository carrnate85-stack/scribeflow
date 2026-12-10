export type Template = {
  id: string;
  name: string;
  type: string;
  description: string;
  content: string;
  contentHtml?: string;
};

export type TemplateVaultPayload = {
  version: 1;
  updatedAt: number;
  lastWriter?: string;
  templates: Template[];
};

export type Quicktext = {
  id: string;
  shortcut: string;
  title: string;
  content: string;
  category: string;
};

export type VocabularyItem = {
  id: string;
  heard: string;
  replacement: string;
};

export type WritingToolsVaultPayload = {
  version: 1;
  updatedAt: number;
  lastWriter?: string;
  quicktexts: Quicktext[];
  vocabulary: VocabularyItem[];
};

export type VaultWriteResponse<T> = {
  payload: T;
  conflictCount: number;
  conflictFile: string | null;
  message: string;
};

export type SharedVaultStatus = {
  exists: boolean;
  updatedAt: number | null;
  modifiedAt: number | null;
  lastWriter: string | null;
  conflicts: number;
};

export type SharedStorageStatus = {
  checkedAt: number;
  deviceName: string;
  documentsRoot: string;
  oneDrive: boolean;
  templates: SharedVaultStatus;
  writingTools: SharedVaultStatus;
  update: {
    stage?: string;
    version?: string;
    message?: string;
    updatedAt?: string;
  } | null;
};

export type DictationEngine = "whisper" | "gpt-transcribe" | "chrome";

export type WhisperInstallStatus = {
  status:
    | "checking"
    | "missing"
    | "installing"
    | "starting"
    | "update_available"
    | "installed"
    | "failed";
  installed: boolean;
  message: string;
  expectedReleaseVersion?: string;
  installedReleaseVersion?: string | null;
};

export type MicrophoneOption = {
  deviceId: string;
  label: string;
};

export type DockPosition = {
  x: number;
  y: number;
};

export type MicrophoneTestState =
  | "idle"
  | "testing"
  | "heard"
  | "quiet"
  | "failed";

export type PdfMeasurements = {
  /** Canonical date for comparing documents within this encounter. */
  dateOfBirth?: string;
  cpap?: string;
  hst?: string;
  name?: string;
  age?: string;
  gender?: string;
  height?: string;
  weight?: string;
  bmi?: string;
  meds?: string;
  allergies?: string;
  pastMedicalHistory?: string;
  pastSurgicalHistory?: string;
  sleepQuestionnaire?: string;
  ess?: string;
  familyHistory?: string;
  socialHistory?: string;
  /** Context sheet sections that have no intake or referral equivalent. */
  demographics?: string;
  diagnoses?: string;
  visitGoals?: string;
  symptoms?: string;
  plato?: string;
  providers?: string;
  orders?: string;
  previousNote?: string;
  additional?: string;
};

export type PdfFieldToken = `.${Lowercase<Exclude<keyof PdfMeasurements, "dateOfBirth">>}`;

export type LocalPdfFileHandle = {
  getFile: () => Promise<File>;
  remove?: () => Promise<void>;
  requestPermission?: (options: {
    mode: "readwrite";
  }) => Promise<PermissionState>;
};

export type PdfPickerWindow = Window &
  typeof globalThis & {
    showOpenFilePicker?: (options: {
      multiple: boolean;
      types: Array<{
        description: string;
        accept: Record<string, string[]>;
      }>;
    }) => Promise<LocalPdfFileHandle[]>;
  };

export type SpeechRecognitionPhraseLike = {
  phrase: string;
  boost: number;
};

export type SpeechRecognitionEventLike = Event & {
  resultIndex: number;
  results: {
    [index: number]: {
      isFinal: boolean;
      [index: number]: { transcript: string };
    };
    length: number;
  };
};

export type SpeechRecognitionErrorEventLike = Event & {
  error?: string;
  message?: string;
};

export type SpeechRecognitionAvailability =
  | "available"
  | "downloadable"
  | "downloading"
  | "unavailable";

export type SpeechRecognitionOptions = {
  langs: string[];
  processLocally: boolean;
  quality?: "command" | "search" | "dictation" | "conversation";
};

export type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  processLocally?: boolean;
  phrases?: SpeechRecognitionPhraseLike[];
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
};

export type RecognitionConstructor = {
  new (): Recognition;
  available?: (
    options: SpeechRecognitionOptions,
  ) => Promise<SpeechRecognitionAvailability>;
  install?: (options: SpeechRecognitionOptions) => Promise<boolean>;
};

export type SpeechRecognitionPhraseConstructor = {
  new (phrase: string, boost: number): SpeechRecognitionPhraseLike;
};

declare global {
  interface Window {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
    SpeechRecognitionPhrase?: SpeechRecognitionPhraseConstructor;
  }
}

