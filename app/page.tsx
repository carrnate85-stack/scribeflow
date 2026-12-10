"use client";
import { GptKeySettings, GptPermissionDialog, GptReferralDialog } from "./gpt-key-settings";
import { useDictation } from "./hooks/use-dictation";
import { useSharedLibrary } from "./hooks/use-shared-library";
import { usePdfImports } from "./hooks/use-pdf-imports";
import { useNoteEditor } from "./hooks/use-note-editor";

import {
  ChangeEvent,
  FormEvent,
  KeyboardEvent,
  PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { finishAndCopyNote } from "./lib/copy-note";
import packageInfo from "../package.json";

import type { Template, Quicktext, VocabularyItem, DictationEngine, DockPosition, PdfFieldToken } from "./lib/types";
import { storageKeys, legacyPatientDataStorageKeys, parseDockPosition, formatSyncTime } from "./lib/library";
import { plainTextToHtml } from "./lib/html";
import { pdfFieldTokens, resolveMeasurementTokens } from "./lib/pdf";
import { referralTokenPattern } from "./lib/referral-tokens";
import { useDotPhraseHighlight } from "./hooks/use-dot-phrase-highlight";
import { formatDuration } from "./lib/dictation";

export default function Home() {
  const editor = useNoteEditor();
  const { note, noteCopied, currentToken, activeFormats, setNoteCopied, noteRef, lastSelectionRef, syncEditorState, rememberSelection, getCaretToken, updateEditorSelectionState, insertEditorText, setEditorText } = editor;
  const [activePanel, setActivePanel] = useState<
    "quicktext" | "templates" | "vocabulary"
  >("templates");
  const [search, setSearch] = useState("");
  const [showSyncDashboard, setShowSyncDashboard] = useState(false);
  const [showSystemCheck, setShowSystemCheck] = useState(false);
  const [systemCheckRefreshing, setSystemCheckRefreshing] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(true);
  const [dockPosition, setDockPosition] = useState<DockPosition | null>(null);
  const hasCustomDockPosition = dockPosition !== null;
  const [dockDragging, setDockDragging] = useState(false);
  const [toast, setToast] = useState("");
  const { quicktexts, templates, templatesReady, templateStorageStatus, vocabulary, writingToolsReady, writingToolsStorageStatus, sharedStorageStatus, syncRefreshing, syncConflictNotice, refreshSharedLibraryRef, saveWritingTools, saveTemplates } = useSharedLibrary(setToast);
  const [showQuicktextForm, setShowQuicktextForm] = useState(false);
  const [editingQuicktext, setEditingQuicktext] =
    useState<Quicktext | null>(null);
  const [showTemplateForm, setShowTemplateForm] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<Template | null>(null);
  const [showVocabularyForm, setShowVocabularyForm] = useState(false);
  const [editingVocabulary, setEditingVocabulary] =
    useState<VocabularyItem | null>(null);
  const [learningHeard, setLearningHeard] = useState("");
  const [editingGptKey, setEditingGptKey] = useState(false);
  const [copying, setCopying] = useState(false);
  const copyingRef = useRef(false);
  const copyController = useRef<AbortController | null>(null);
  const { billingBlocked, setBillingBlocked, askGptPermission, allowGptRecording, resetGptPermission, gptReady, setGptReady, whisperConnectionError, invalidateSession, isRecording, dictationEngine, microphones, selectedMicrophoneId, microphoneTestState, microphoneLevel, microphoneTestMessage, elapsed, lastRecognizedPhrase, interimText, speechSupported, whisperSupported, whisperReady, whisperInstallStatus, whisperUpdatePromptDismissed, pendingTranscriptions, startingRecording, status, setDictationEngine, setSelectedMicrophoneId, setElapsed, setLastRecognizedPhrase, setStatus, setWhisperUpdatePromptDismissed, dictationWork, whisperSessionRef, isRecordingRef, stopRecording, toggleRecording, refreshMicrophones, stopMicrophoneTest, startMicrophoneTest, refreshWhisperInstallStatus, installWhisper, restartWhisper } = useDictation(editor, vocabulary, setToast, copyingRef);
  function resetNoteForPatient() {
    if (note.trim() && !noteCopied && !window.confirm("This intake is for a different patient. Discard the uncopied note and start the new patient?")) return false;
    stopRecording();
    invalidateSession();
    copyController.current?.abort();
    setEditorText("");
    setElapsed(0);
    setLastRecognizedPhrase("");
    setLearningHeard("");
    return true;
  }

  const pdf = usePdfImports(editor, setToast, () => resetNoteForPatient());
  const { pdfMeasurements, pdfStatus, papPdfStatus, hstStatus, showHstPaste, setShowHstPaste, hstPasteText, setHstPasteText, isScanningPdf, pdfInputRef, papPdfInputRef, referralInputRef, handleReferralUpload, closeHstPaste, importHstResults, choosePdf, handlePdfUpload, handlePapPdfUpload } = pdf;
  const templateEditorRef = useRef<HTMLDivElement | null>(null);
  const templateSelectionRef = useRef<Range | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const dockDragRef = useRef<{
    offsetX: number;
    offsetY: number;
    latest: DockPosition;
  } | null>(null);

  useEffect(() => {
    if (!showTemplateForm) return;
    const editor = templateEditorRef.current;
    if (!editor) return;

    editor.innerHTML =
      editingTemplate?.contentHtml ||
      plainTextToHtml(editingTemplate?.content ?? "");
    templateSelectionRef.current = null;
  }, [editingTemplate, showTemplateForm]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
    const storedDockCollapsed = window.localStorage.getItem(
      storageKeys.dictationDockCollapsed,
    );
    const storedDockPosition = parseDockPosition(
      window.localStorage.getItem(storageKeys.dictationDockPosition),
    );
    if (storedDockCollapsed === "false") {
      setDockCollapsed(false);
    }
    setDockPosition(storedDockPosition);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    const handleShortcut = (event: globalThis.KeyboardEvent) => {
      if (
        event.code === "Backquote" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.repeat
      ) {
        event.preventDefault();
        toggleRecording();
      }
      if (event.ctrlKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        document.getElementById("library-search")?.focus();
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [toggleRecording]);

  const filteredQuicktexts = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return quicktexts;
    return quicktexts.filter((item) =>
      `${item.shortcut} ${item.title} ${item.category}`
        .toLowerCase()
        .includes(query),
    );
  }, [quicktexts, search]);

  const filteredTemplates = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return templates;
    return templates.filter((item) =>
      `${item.name} ${item.type} ${item.description}`
        .toLowerCase()
        .includes(query),
    );
  }, [search, templates]);

  const filteredVocabulary = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return vocabulary;
    return vocabulary.filter((item) =>
      `${item.heard} ${item.replacement}`.toLowerCase().includes(query),
    );
  }, [search, vocabulary]);

  const matchingSuggestions = useMemo(() => {
    if (!currentToken) return [];
    return quicktexts
      .filter((item) => item.shortcut.toLowerCase().startsWith(currentToken.toLowerCase()))
      .slice(0, 3);
  }, [currentToken, quicktexts]);

  function expandQuicktext(
    item: Quicktext,
    replaceToken = Boolean(currentToken),
  ) {
    insertEditorText(item.content, replaceToken);
    setToast(`${item.shortcut} inserted`);
  }

  function handleNoteKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const token = getCaretToken();
    if (
      (event.key === " " || event.key === "Enter" || event.key === "Tab") &&
      token
    ) {
      const pdfFieldValue = resolveMeasurementTokens(token, pdfMeasurements);
      if (pdfFieldValue.toLowerCase() !== token.toLowerCase()) {
        event.preventDefault();
        insertEditorText(pdfFieldValue, true);
        return;
      }
      const match = quicktexts.find(
        (item) => item.shortcut.toLowerCase() === token.toLowerCase(),
      );
      if (match) {
        event.preventDefault();
        expandQuicktext(match, true);
        return;
      }
    }
    if (event.key === "Tab" && matchingSuggestions[0]) {
      event.preventDefault();
      expandQuicktext(matchingSuggestions[0], true);
    }
  }

  function applyFormatting(command: "bold" | "underline") {
    const editor = noteRef.current;
    const selection = window.getSelection();
    if (!editor || !selection) return;

    if (lastSelectionRef.current) {
      selection.removeAllRanges();
      selection.addRange(lastSelectionRef.current);
    }

    editor.focus();
    document.execCommand(command, false);
    syncEditorState();
    updateEditorSelectionState();
  }

  function applyTemplate(template: Template) {
    const hasContent = note.trim().length > 0;
    const warning = noteCopied
      ? "Replace the current note with this template?"
      : "This note has not been copied. Replace it with this template?";
    if (hasContent && !window.confirm(warning)) {
      return;
    }
    pdf.cancelPending();
    stopRecording();
    invalidateSession();
    copyController.current?.abort();
    setEditorText(
      resolveMeasurementTokens(template.content, pdfMeasurements),
      template.contentHtml
        ? resolveMeasurementTokens(
            template.contentHtml,
            pdfMeasurements,
            true,
          )
        : undefined,
    );
    setToast(`${template.name} applied`);
    window.requestAnimationFrame(() => noteRef.current?.focus());
  }

  function saveQuicktexts(nextQuicktexts: Quicktext[]) {
    saveWritingTools(nextQuicktexts, vocabulary);
  }

  function openQuicktextForm(item: Quicktext | null = null) {
    setEditingQuicktext(item);
    setShowQuicktextForm(true);
  }

  function addQuicktext(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const shortcut = String(data.get("shortcut") || "")
      .trim()
      .replace(/^\.*(?=.)/, ".");
    const title = String(data.get("title") || "").trim();
    const content = String(data.get("content") || "").trim();
    if (!shortcut || !title || !content) return;
    const normalizedShortcut = shortcut.startsWith(".")
      ? shortcut
      : `.${shortcut}`;
    if (editingQuicktext) {
      saveQuicktexts(
        quicktexts.map((item) =>
          item.id === editingQuicktext.id
            ? {
                ...item,
                shortcut: normalizedShortcut,
                title,
                content,
              }
            : item,
        ),
      );
    } else {
      saveQuicktexts([
        ...quicktexts,
        {
          id: `${Date.now()}`,
          shortcut: normalizedShortcut,
          title,
          content,
          category: "Custom",
        },
      ]);
    }
    setShowQuicktextForm(false);
    setEditingQuicktext(null);
    setToast(editingQuicktext ? "Quicktext updated" : "Quicktext saved");
  }

  function deleteQuicktext(item: Quicktext) {
    if (!window.confirm(`Delete the "${item.title}" quicktext?`)) return;
    saveQuicktexts(quicktexts.filter((entry) => entry.id !== item.id));
    setShowQuicktextForm(false);
    setEditingQuicktext(null);
    setToast("Quicktext deleted");
  }

  function saveVocabulary(nextVocabulary: VocabularyItem[]) {
    saveWritingTools(quicktexts, nextVocabulary);
  }

  function openVocabularyForm(item: VocabularyItem | null = null) {
    setEditingVocabulary(item);
    setLearningHeard("");
    setShowVocabularyForm(true);
  }

  function openVoiceLearning() {
    if (!lastRecognizedPhrase) {
      setToast("Dictate a phrase first, then teach its correction");
      return;
    }
    setEditingVocabulary(null);
    setLearningHeard(lastRecognizedPhrase);
    setActivePanel("vocabulary");
    setShowVocabularyForm(true);
  }

  function saveVocabularyItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const heard = String(data.get("heard") || "").trim();
    const replacement = String(data.get("replacement") || "").trim();
    if (!heard || !replacement) return;

    if (editingVocabulary) {
      saveVocabulary(
        vocabulary.map((item) =>
          item.id === editingVocabulary.id
            ? { ...item, heard, replacement }
            : item,
        ),
      );
      setToast("Vocabulary term updated");
    } else {
      const existingTerm = vocabulary.find(
        (item) => item.heard.toLowerCase() === heard.toLowerCase(),
      );
      if (existingTerm) {
        saveVocabulary(
          vocabulary.map((item) =>
            item.id === existingTerm.id
              ? { ...item, heard, replacement }
              : item,
          ),
        );
        setToast(
          learningHeard
            ? "Voice correction updated"
            : "Vocabulary term updated",
        );
      } else {
        saveVocabulary([
          ...vocabulary,
          {
            id: `vocabulary-${Date.now()}`,
            heard,
            replacement,
          },
        ]);
        setToast(
          learningHeard ? "Voice correction learned" : "Vocabulary term added",
        );
      }
    }

    setShowVocabularyForm(false);
    setEditingVocabulary(null);
    setLearningHeard("");
  }

  function deleteVocabularyItem(item: VocabularyItem) {
    if (!window.confirm(`Remove "${item.replacement}" from vocabulary?`)) {
      return;
    }
    saveVocabulary(vocabulary.filter((entry) => entry.id !== item.id));
    setShowVocabularyForm(false);
    setEditingVocabulary(null);
    setLearningHeard("");
    setToast("Vocabulary term removed");
  }

  function openTemplateForm(template: Template | null = null) {
    setEditingTemplate(template);
    templateSelectionRef.current = null;
    setShowTemplateForm(true);
  }

  function rememberTemplateSelection() {
    const editor = templateEditorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    if (editor.contains(range.commonAncestorContainer)) {
      templateSelectionRef.current = range.cloneRange();
    }
  }

  function applyTemplateFormatting(command: "bold" | "underline") {
    const editor = templateEditorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection) return;

    if (
      templateSelectionRef.current &&
      editor.contains(templateSelectionRef.current.commonAncestorContainer)
    ) {
      selection.removeAllRanges();
      selection.addRange(templateSelectionRef.current);
    }

    editor.focus();
    document.execCommand(command, false);
    rememberTemplateSelection();
  }

  function insertTemplateField(field: PdfFieldToken) {
    const editor = templateEditorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection) return;

    if (
      templateSelectionRef.current &&
      editor.contains(templateSelectionRef.current.commonAncestorContainer)
    ) {
      selection.removeAllRanges();
      selection.addRange(templateSelectionRef.current);
    } else {
      const range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
    }

    editor.focus();
    document.execCommand("insertText", false, field);
    rememberTemplateSelection();
  }

  function handleTemplateEditorKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!event.ctrlKey && !event.metaKey) return;
    const key = event.key.toLowerCase();
    if (key !== "b" && key !== "u") return;
    event.preventDefault();
    applyTemplateFormatting(key === "b" ? "bold" : "underline");
  }

  function pastePlainTextIntoTemplate(
    event: React.ClipboardEvent<HTMLDivElement>,
  ) {
    event.preventDefault();
    document.execCommand(
      "insertText",
      false,
      event.clipboardData.getData("text/plain"),
    );
    rememberTemplateSelection();
  }

  function readTemplateDraft(form: HTMLFormElement) {
    const data = new FormData(form);
    const name = String(data.get("name") || "").trim();
    const type = String(data.get("type") || "").trim();
    const description = String(data.get("description") || "").trim();
    const content = (
      templateEditorRef.current?.innerText.replace(/\u00a0/g, " ") || ""
    ).trim();
    const contentHtml =
      templateEditorRef.current?.innerHTML.trim() || plainTextToHtml(content);
    if (!name || !type || !description || !content) {
      setToast("Complete every template field");
      return null;
    }
    return { name, type, description, content, contentHtml };
  }

  function saveTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const draft = readTemplateDraft(event.currentTarget);
    if (!draft) return;
    const latest = templates.find(template => template.id === editingTemplate?.id);
    if (editingTemplate && latest &&
        latest.name === editingTemplate.name && latest.type === editingTemplate.type &&
        latest.description === editingTemplate.description && latest.content === editingTemplate.content &&
        latest.contentHtml === editingTemplate.contentHtml) {
      saveTemplates(templates.map(template => template.id === latest.id ? { ...latest, ...draft } : template));
      setToast("Template updated");
    } else {
      const name = editingTemplate && latest ? `${draft.name} (edited copy)` : draft.name;
      saveTemplates([...templates, { ...draft, name, id: `template-${crypto.randomUUID()}` }]);
      setToast(editingTemplate ? "The shared template changed. Your edits were saved as a new template." : "Template created");
    }

    setShowTemplateForm(false);
    setEditingTemplate(null);
    templateSelectionRef.current = null;
  }

  function duplicateTemplate(form: HTMLFormElement | null) {
    if (!form) return;
    const draft = readTemplateDraft(form);
    if (!draft) return;
    const duplicate = {
      ...draft,
      id: `template-${crypto.randomUUID()}`,
      name: `${draft.name} copy`,
    };
    saveTemplates([...templates, duplicate]);
    setEditingTemplate(duplicate);
    setToast("Template duplicated");
  }

  function deleteTemplate(template: Template) {
    if (!window.confirm(`Delete the "${template.name}" template?`)) return;
    saveTemplates(templates.filter((item) => item.id !== template.id));
    setShowTemplateForm(false);
    setEditingTemplate(null);
    setToast("Template deleted");
  }

  async function copyNote() {
    if (copyingRef.current || startingRecording) return;
    copyingRef.current = true;
    setCopying(true);
    const session = whisperSessionRef.current;
    const controller = new AbortController();
    copyController.current = controller;
    try {
      await finishAndCopyNote({
        signal: controller.signal,
        finish: async () => {
          if (isRecordingRef.current || isRecording) stopRecording();
          await dictationWork.current.finish(session);
        },
        isCurrent: () => session === whisperSessionRef.current,
        read: () => ({ text: noteRef.current?.innerText.replace(/\u00a0/g, " ") || "", html: noteRef.current?.innerHTML || "" }),
        write: async ({ text, html }) => {
          try {
            if (!("ClipboardItem" in window) || !navigator.clipboard.write) throw new Error("Use plain text");
            await navigator.clipboard.write([new ClipboardItem({
              "text/plain": new Blob([text], { type: "text/plain" }),
              "text/html": new Blob([html || plainTextToHtml(text)], { type: "text/html" }),
            })]);
          } catch {
            await navigator.clipboard.writeText(text);
          }
        },
        markCopied: () => { setNoteCopied(true); setToast("Note copied to clipboard"); },
      });
    } catch (error) {
      if (session === whisperSessionRef.current) {
        setNoteCopied(false);
        setToast(error instanceof Error ? error.message : "Copy failed. Your note is still here.");
        dictationWork.current.clearFailures(session);
      }
    } finally { copyingRef.current = false; setCopying(false); }
  }

  function newNote() {
    const warning = noteCopied
      ? "Start a new note? Your current note will be cleared."
      : "This note has not been copied. Start a new note and discard it?";
    if ((note.trim() || isRecording || pendingTranscriptions > 0 || startingRecording) && !window.confirm(warning)) {
      return;
    }
    stopRecording();
    invalidateSession();
    copyController.current?.abort();
    setEditorText("");
    setElapsed(0);
    pdf.reset();
    setLastRecognizedPhrase("");
    setLearningHeard("");
    legacyPatientDataStorageKeys.forEach((key) =>
      window.localStorage.removeItem(key),
    );
    window.requestAnimationFrame(() => noteRef.current?.focus());
  }

  function changeDictationEngine(event: ChangeEvent<HTMLSelectElement>) {
    if (isRecording || startingRecording || pendingTranscriptions > 0 || copying) return;
    const nextEngine = event.currentTarget.value as DictationEngine;
    if (nextEngine !== "whisper" && nextEngine !== "chrome" && nextEngine !== "gpt-transcribe") return;
    stopMicrophoneTest(false);
    resetGptPermission();
    setEditingGptKey(false);
    setDictationEngine(nextEngine);
    window.localStorage.setItem(storageKeys.dictationEngine, nextEngine);
    setStatus(
      nextEngine === "gpt-transcribe" ? "Ready · GPT Transcribe" : nextEngine === "whisper"
        ? whisperReady
          ? "Ready · Whisper local"
          : "Loading local Whisper model"
        : "Ready · Chrome offline",
    );
  }

  function changeMicrophone(event: ChangeEvent<HTMLSelectElement>) {
    const microphoneId = event.currentTarget.value;
    stopMicrophoneTest(false);
    setSelectedMicrophoneId(microphoneId);
    window.localStorage.setItem(storageKeys.microphoneId, microphoneId);
    const selectedMicrophone = microphones.find(
      (microphone) => microphone.deviceId === microphoneId,
    );
    setToast(
      microphoneId === "default"
        ? "Using the system default microphone"
        : `Microphone selected: ${selectedMicrophone?.label || "Input device"}`,
    );
  }

  const clampDockPosition = useCallback((position: DockPosition) => {
    const dock = dockRef.current;
    const width = dock?.offsetWidth || (dockCollapsed ? 154 : 820);
    const height = dock?.offsetHeight || (dockCollapsed ? 68 : 100);
    return {
      x: Math.max(8, Math.min(position.x, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(position.y, window.innerHeight - height - 8)),
    };
  }, [dockCollapsed]);

  function beginDockDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    const dock = dockRef.current;
    if (!dock) return;
    const rectangle = dock.getBoundingClientRect();
    const startingPosition = {
      x: rectangle.left,
      y: rectangle.top,
    };
    dockDragRef.current = {
      offsetX: event.clientX - rectangle.left,
      offsetY: event.clientY - rectangle.top,
      latest: startingPosition,
    };
    setDockPosition(startingPosition);
    setDockDragging(true);
    event.preventDefault();
  }

  useEffect(() => {
    if (!dockDragging) return;
    const moveDock = (event: PointerEvent) => {
      const drag = dockDragRef.current;
      if (!drag) return;
      const next = clampDockPosition({
        x: event.clientX - drag.offsetX,
        y: event.clientY - drag.offsetY,
      });
      drag.latest = next;
      setDockPosition(next);
    };
    const finishDockDrag = () => {
      const finalPosition = dockDragRef.current?.latest;
      dockDragRef.current = null;
      setDockDragging(false);
      if (finalPosition) {
        window.localStorage.setItem(
          storageKeys.dictationDockPosition,
          JSON.stringify(finalPosition),
        );
      }
    };
    window.addEventListener("pointermove", moveDock);
    window.addEventListener("pointerup", finishDockDrag, { once: true });
    window.addEventListener("pointercancel", finishDockDrag, { once: true });
    return () => {
      window.removeEventListener("pointermove", moveDock);
      window.removeEventListener("pointerup", finishDockDrag);
      window.removeEventListener("pointercancel", finishDockDrag);
    };
  }, [clampDockPosition, dockDragging]);

  useEffect(() => {
    if (!hasCustomDockPosition) return;
    const keepDockVisible = () => {
      setDockPosition((current) => {
        if (!current) return current;
        const next = clampDockPosition(current);
        if (next.x === current.x && next.y === current.y) return current;
        window.localStorage.setItem(
          storageKeys.dictationDockPosition,
          JSON.stringify(next),
        );
        return next;
      });
    };
    const frame = window.requestAnimationFrame(keepDockVisible);
    window.addEventListener("resize", keepDockVisible);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", keepDockVisible);
    };
  }, [clampDockPosition, dockCollapsed, hasCustomDockPosition]);

  function toggleDockCollapsed() {
    const next = !dockCollapsed;
    setDockCollapsed(next);
    window.localStorage.setItem(
      storageKeys.dictationDockCollapsed,
      String(next),
    );
  }

  function resetDockPosition() {
    setDockPosition(null);
    setDockCollapsed(true);
    window.localStorage.removeItem(storageKeys.dictationDockPosition);
    window.localStorage.setItem(storageKeys.dictationDockCollapsed, "true");
    setToast("Microphone returned beside the ScribeFlow name");
  }

  const refreshSystemCheck = useCallback(async () => {
    setSystemCheckRefreshing(true);
    try {
      await Promise.all([
        refreshWhisperInstallStatus(),
        refreshMicrophones(),
        refreshSharedLibraryRef.current?.(false) ?? Promise.resolve(),
      ]);
      setToast("System check refreshed");
    } finally {
      setSystemCheckRefreshing(false);
    }
  }, [refreshMicrophones, refreshWhisperInstallStatus, refreshSharedLibraryRef]);

  const wordCount = note.trim() ? note.trim().split(/\s+/).length : 0;
  const dotPhrases = useMemo(() => [...pdfFieldTokens, ...quicktexts.map(item => item.shortcut)], [quicktexts]);
  const unfilledDotPhrases = useDotPhraseHighlight(noteRef, note, dotPhrases);
  const activeEngineSupported =
    dictationEngine === "gpt-transcribe" ? whisperSupported && gptReady && !billingBlocked : dictationEngine === "whisper"
      ? whisperSupported && whisperReady
      : speechSupported;
  const selectedMicrophoneLabel =
    selectedMicrophoneId === "default"
      ? "System default"
      : microphones.find(
          (microphone) => microphone.deviceId === selectedMicrophoneId,
        )?.label || "Selected microphone";
  const sharedLibraryReady = Boolean(
    sharedStorageStatus?.templates.exists &&
      sharedStorageStatus.writingTools.exists,
  );
  const systemIssueCount =
    (whisperInstallStatus.installed ? 0 : 1) +
    (microphones.length > 0 ? 0 : 1) +
    (sharedStorageStatus?.oneDrive ? 0 : 1) +
    (sharedLibraryReady ? 0 : 1);
  const dockStyle = dockPosition
    ? {
        left: `${dockPosition.x}px`,
        top: `${dockPosition.y}px`,
        bottom: "auto",
        transform: "none",
      }
    : undefined;

  useEffect(() => {
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      if ((!note.trim() || noteCopied) && !isRecording && pendingTranscriptions === 0 && !copying) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [note, noteCopied, isRecording, pendingTranscriptions, copying]);

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            S
          </span>
          <div>
            <strong>ScribeFlow</strong>
            <span>Clinical dictation</span>
          </div>
        </div>
        <div className="privacy-badge">
          <span className="privacy-dot" aria-hidden="true" />
          {dictationEngine === "gpt-transcribe" ? "Dictation audio is sent to OpenAI" : "Dictation stays on this device"} · Library syncs through OneDrive
        </div>
        <div className="top-actions">
          <label
            className="topbar-microphone-picker"
            title="Dictation microphone"
          >
            <span>Mic</span>
            <select
              value={selectedMicrophoneId}
              onChange={changeMicrophone}
              disabled={isRecording}
              aria-label="Top bar microphone selection"
            >
              <option value="default">System default</option>
              {microphones
                .filter((microphone) => microphone.deviceId !== "default")
                .map((microphone) => (
                  <option value={microphone.deviceId} key={microphone.deviceId}>
                    {microphone.label}
                  </option>
                ))}
            </select>
          </label>
                    <label className="topbar-microphone-picker topbar-engine-picker">
                      <span>Engine</span>
                      <select
                        value={dictationEngine}
                        onChange={changeDictationEngine}
                        disabled={isRecording || startingRecording || pendingTranscriptions > 0 || copying}
                        aria-label="Dictation engine"
                      >
                        <option value="whisper">
                          Whisper (local)
                        </option>
                        <option value="chrome">Chrome offline</option>
                        <option value="gpt-transcribe">GPT Transcribe</option>
                      </select>
                    </label>
          {dictationEngine === "gpt-transcribe" && gptReady && (
            <button className="button subtle" type="button" aria-label="Manage OpenAI API key"
              aria-expanded={editingGptKey} disabled={isRecording || startingRecording || pendingTranscriptions > 0 || copying}
              onClick={() => setEditingGptKey(open => !open)}>API key</button>
          )}
          <button
            className={`sync-status-button system-status-button ${
              systemIssueCount > 0 ? "has-attention" : ""
            }`}
            type="button"
            onClick={() => {
              setShowSystemCheck(true);
              void refreshSystemCheck();
            }}
            aria-haspopup="dialog"
            aria-label="Open system check"
          >
            <span className="system-status-icon" aria-hidden="true">
              {systemIssueCount > 0 ? "!" : "✓"}
            </span>
            <span>
              <strong>System check</strong>
              <small>{systemIssueCount > 0 ? "Needs attention" : "Ready"}</small>
            </span>
          </button>
          <button
            className={`sync-status-button ${
              sharedStorageStatus &&
              sharedStorageStatus.templates.conflicts +
                sharedStorageStatus.writingTools.conflicts >
                0
                ? "has-conflicts"
                : ""
            }`}
            type="button"
            onClick={() => setShowSyncDashboard(true)}
            aria-haspopup="dialog"
            aria-label="Open shared library status"
          >
            <span className="sync-status-icon" aria-hidden="true" />
            <span>
              <strong>Shared library</strong>
              <small>
                {sharedStorageStatus?.oneDrive
                  ? "OneDrive folder"
                  : "Check sync"}
              </small>
            </span>
          </button>
          <button className="button subtle" type="button" onClick={newNote}>
            <span aria-hidden="true">＋</span> New note
          </button>
          {note.trim() && (
            <span
              className={`copy-status ${noteCopied ? "copied" : "pending"}`}
              role="status"
              aria-live="polite"
            >
              <span aria-hidden="true">{noteCopied ? "✓" : "•"}</span>
              {noteCopied ? "Copied" : "Not copied"}
            </span>
          )}
          <button
            className="button primary"
            type="button"
            onClick={copyNote}
            disabled={copying || startingRecording || (!note.trim() && !isRecording && pendingTranscriptions === 0)}
          >
            {copying ? "Finishing dictation and copying…" : isRecording || pendingTranscriptions > 0 ? "Finish dictation and copy" : "Copy note"}
          </button>
        </div>
      </header>

      {dictationEngine === "whisper" &&
        (!whisperReady ||
          whisperInstallStatus.status === "update_available") && (
          <section
            className={`whisper-setup-banner ${whisperInstallStatus.status}`}
            aria-live="polite"
          >
            <div>
              <strong>
                {whisperInstallStatus.status === "installing"
                  ? "Installing Whisper on this computer"
                  : whisperInstallStatus.status === "starting"
                    ? "Starting Whisper"
                    : whisperInstallStatus.status === "update_available"
                      ? "Whisper update available"
                      : whisperInstallStatus.installed
                        ? "Whisper needs attention"
                        : "Whisper is recommended"}
              </strong>
              <span>{whisperConnectionError || whisperInstallStatus.message}</span>
            </div>
            {!whisperInstallStatus.installed &&
              whisperInstallStatus.status !== "installing" &&
              whisperInstallStatus.status !== "starting" &&
              whisperInstallStatus.status !== "checking" && (
                <button
                  className="button primary"
                  type="button"
                  onClick={() => void installWhisper()}
                >
                  {whisperInstallStatus.status === "failed"
                    ? "Try Whisper install again"
                    : "Install Whisper"}
                </button>
              )}
            {whisperInstallStatus.installed &&
              whisperInstallStatus.status === "installed" && (
                <>
                  <button
                    className="button primary"
                    type="button"
                    onClick={() => void restartWhisper()}
                  >
                    Start Whisper
                  </button>
                  <button
                    className="button subtle"
                    type="button"
                    onClick={() => void installWhisper()}
                  >
                    Repair or update Whisper
                  </button>
                </>
              )}
            {whisperInstallStatus.status === "update_available" && (
              <button
                className="button primary"
                type="button"
                onClick={() => void installWhisper()}
              >
                Update Whisper
              </button>
            )}
            {(whisperInstallStatus.status === "installing" ||
              whisperInstallStatus.status === "starting") && (
              <span className="whisper-install-spinner" aria-hidden="true" />
            )}
          </section>
        )}

      {dictationEngine === "gpt-transcribe" && billingBlocked && gptReady && (
        <section className="whisper-setup-banner" role="status">
          <div><strong>GPT dictation paused</strong><span>OpenAI reported exhausted credits or a billing limit. Update billing to resume, or choose Whisper for local dictation.</span></div>
          <button className="button subtle" type="button" onClick={async () => {
            try {
              const response = await fetch("http://127.0.0.1:43111/gpt/resume", { method: "POST", signal: AbortSignal.timeout(5000) });
              if (!response.ok) throw new Error();
              setBillingBlocked(false);
            } catch { setToast("Could not resume GPT. Reopen ScribeFlow and try again."); }
          }}>Resume after billing update</button>
        </section>
      )}
      {askGptPermission && <GptPermissionDialog onAllow={allowGptRecording} onCancel={() => resetGptPermission()} />}
      {pdf.askGptReferral && <GptReferralDialog onAnswer={pdf.answerGptReferral} />}
      {dictationEngine === "gpt-transcribe" && (gptReady === false || editingGptKey) && (
        <GptKeySettings configured={gptReady === true} onCancel={() => setEditingGptKey(false)}
          onForget={() => {
            resetGptPermission(true);
            window.localStorage.removeItem(storageKeys.gptReferralPermission);
            setToast("ScribeFlow will ask before your next GPT recording or referral.");
          }}
          onConfigured={configured => { setBillingBlocked(false); setGptReady(configured); resetGptPermission(true); setEditingGptKey(false); }}
          disabled={isRecording || startingRecording || pendingTranscriptions > 0 || copying} />
      )}
      <div className={pdf.referralText !== null ? "workspace with-referral" : "workspace"}>
        <aside className="library-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Your library</p>
              <h2>Writing tools</h2>
            </div>
            <button
              className="icon-button"
              type="button"
              disabled={activePanel === "templates" ? !templatesReady : !writingToolsReady}
              aria-label={
                activePanel === "quicktext"
                  ? "Create quicktext"
                  : activePanel === "templates"
                    ? "Create template"
                    : "Add vocabulary term"
              }
              title={
                activePanel === "quicktext"
                  ? "Create quicktext"
                  : activePanel === "templates"
                    ? "Create template"
                    : "Add vocabulary term"
              }
              onClick={() =>
                activePanel === "quicktext"
                  ? openQuicktextForm()
                  : activePanel === "templates"
                    ? openTemplateForm()
                    : openVocabularyForm()
              }
            >
              +
            </button>
          </div>

          <div className="segmented-control" aria-label="Library view">
            <button
              type="button"
              className={activePanel === "templates" ? "active" : ""}
              onClick={() => setActivePanel("templates")}
            >
              Templates
            </button>
            <button
              type="button"
              className={activePanel === "quicktext" ? "active" : ""}
              onClick={() => setActivePanel("quicktext")}
            >
              Quicktext
            </button>
            <button
              type="button"
              className={activePanel === "vocabulary" ? "active" : ""}
              onClick={() => setActivePanel("vocabulary")}
            >
              Vocabulary
            </button>
          </div>

          <label className="search-box" htmlFor="library-search">
            <span aria-hidden="true">⌕</span>
            <input
              id="library-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search library"
              aria-keyshortcuts="Control+K"
            />
            <kbd>Ctrl K</kbd>
          </label>

          <div className="library-list">
            {activePanel === "quicktext" ? (
              <>
                <div className="list-meta">
                  <span>
                    {writingToolsReady
                      ? `${filteredQuicktexts.length} snippets`
                      : "Loading Quicktext"}
                  </span>
                  <span>{writingToolsStorageStatus}</span>
                </div>
                {filteredQuicktexts.map((item) => (
                  <div className="quicktext-library-card" key={item.id}>
                    <button
                      className="library-item quicktext-item"
                      type="button"
                      onClick={() => expandQuicktext(item)}
                    >
                      <span className="item-topline">
                        <code>{item.shortcut}</code>
                        <span className="category">{item.category}</span>
                      </span>
                      <strong>{item.title}</strong>
                      <span className="snippet-preview">{item.content}</span>
                    </button>
                    <button
                      className="quicktext-edit-button"
                      type="button"
                      disabled={!writingToolsReady}
                      onClick={() => openQuicktextForm(item)}
                      aria-label={`Edit ${item.title}`}
                    >
                      Edit
                    </button>
                  </div>
                ))}
              </>
            ) : activePanel === "templates" ? (
              <>
                <div className="list-meta">
                  <span>
                    {templatesReady
                      ? `${filteredTemplates.length} templates`
                      : "Loading templates"}
                  </span>
                  <span>{templateStorageStatus}</span>
                </div>
                {!templatesReady ? (
                  <div className="vocabulary-empty">
                    <strong>Restoring your templates</strong>
                    <span>Checking the protected copy on this PC.</span>
                  </div>
                ) : filteredTemplates.map((template) => (
                  <div className="template-library-card" key={template.id}>
                    <button
                      className="library-item template-item"
                      type="button"
                      onClick={() => applyTemplate(template)}
                    >
                      <span className="template-glyph" aria-hidden="true">
                        {template.name.slice(0, 1)}
                      </span>
                      <span>
                        <span className="item-topline">
                          <strong>{template.name}</strong>
                          <span className="category">{template.type}</span>
                        </span>
                        <span className="snippet-preview">
                          {template.description}
                        </span>
                      </span>
                    </button>
                    <button
                      className="template-edit-button"
                      type="button"
                      onClick={() => openTemplateForm(template)}
                      aria-label={`Edit ${template.name}`}
                    >
                      Edit
                    </button>
                  </div>
                ))}
              </>
            ) : (
              <>
                <div className="list-meta">
                  <span>
                    {writingToolsReady
                      ? `${filteredVocabulary.length} terms`
                      : "Loading vocabulary"}
                  </span>
                  <span>{writingToolsStorageStatus}</span>
                </div>
                {filteredVocabulary.length === 0 ? (
                  <div className="vocabulary-empty">
                    <strong>No custom terms yet</strong>
                    <span>
                      Add specialty names, medications, procedures, or acronyms.
                    </span>
                  </div>
                ) : (
                  filteredVocabulary.map((item) => (
                    <button
                      className="library-item vocabulary-item"
                      type="button"
                      key={item.id}
                      onClick={() => openVocabularyForm(item)}
                      aria-label={`Edit vocabulary ${item.replacement}`}
                    >
                      <span className="vocabulary-heard">
                        Heard: <code>{item.heard}</code>
                      </span>
                      <span className="vocabulary-arrow" aria-hidden="true">
                        ↓
                      </span>
                      <strong>{item.replacement}</strong>
                    </button>
                  ))
                )}
              </>
            )}
          </div>

          <div className="library-tip">
            <span className="tip-icon" aria-hidden="true">
              i
            </span>
            {activePanel === "quicktext" ? (
              <p>
                Type <code>.normalexam</code> then press space to expand it
                inside your note.
              </p>
            ) : activePanel === "templates" ? (
              <p>
                Choose a template to start a note, select <strong>Edit</strong>{" "}
                to manage it, or use <strong>+</strong> to create one.
              </p>
            ) : (
              <p>
                Add what speech recognition may hear and the exact specialty
                term that should replace it.
              </p>
            )}
          </div>
        </aside>

        <section className="note-panel">
          <div className="encounter-strip">
            <strong className="active-patient">Patient: {pdfMeasurements?.name || "No patient imported"}</strong>
            <span>{new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date())}</span>
            <span className="divider" />
            <span>{wordCount} words</span>
            {unfilledDotPhrases > 0 && (
              <span className="unfilled-count" title="Dot phrases still in the note are highlighted in yellow">
                {unfilledDotPhrases} unfilled dot {unfilledDotPhrases === 1 ? "phrase" : "phrases"}
              </span>
            )}
          </div>

          <div className="format-toolbar" aria-label="Text formatting">
            <span>Format</span>
            <button
              type="button"
              className={activeFormats.bold ? "active" : ""}
              aria-label="Bold"
              aria-pressed={activeFormats.bold}
              title="Bold (Ctrl+B)"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => applyFormatting("bold")}
            >
              <strong>B</strong>
            </button>
            <button
              type="button"
              className={activeFormats.underline ? "active" : ""}
              aria-label="Underline"
              aria-pressed={activeFormats.underline}
              title="Underline (Ctrl+U)"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => applyFormatting("underline")}
            >
              <u>U</u>
            </button>
            <span className="format-help">Select text, then choose a style</span>
          </div>

          <div className="pdf-import-row" aria-label="PDF imports">
            <span className="pdf-import-label">Import</span>
            <button
              className={`pdf-import-button ${isScanningPdf ? "disabled" : ""}`}
              type="button"
              onClick={() => void choosePdf()}
              disabled={isScanningPdf || pdf.applying}
            >
              <span aria-hidden="true">PDF</span>
              {isScanningPdf ? "Scanning..." : "Intake PDF"}
            </button>
            <input
              ref={pdfInputRef}
              className="pdf-fallback-input"
              type="file"
              accept="application/pdf,.pdf"
              onChange={handlePdfUpload}
              disabled={isScanningPdf}
            />
            <button className="pdf-import-button" type="button" title="Read a referral into sections for your dot phrases. Uses GPT when you allow it, otherwise the model on this PC" onClick={() => void choosePdf("referral")} disabled={isScanningPdf || pdf.applying}>
              Referral PDF
            </button>
            <input ref={referralInputRef} className="pdf-fallback-input" type="file" aria-label="Choose referral PDF" accept="application/pdf,.pdf" onChange={handleReferralUpload} disabled={isScanningPdf || pdf.applying} />
            <button
              className={`pdf-import-button ${isScanningPdf ? "disabled" : ""}`}
              type="button"
              onClick={() => void choosePdf("cpap")}
              title="Import a PAP compliance report or CPAP follow-up questionnaire"
              disabled={isScanningPdf}
            >
              <span aria-hidden="true">PAP</span>
              {isScanningPdf ? "Scanning..." : "PAP PDF"}
            </button>
            <input
              ref={papPdfInputRef}
              className="pdf-fallback-input"
              type="file"
              accept="application/pdf,.pdf"
              onChange={handlePapPdfUpload}
              disabled={isScanningPdf}
            />
            <button
              className="pdf-import-button"
              type="button"
              onClick={() => {
                setHstPasteText("");
                setShowHstPaste(true);
              }}
            >
              <span aria-hidden="true">HST</span>
              Paste HST
            </button>
            <button
              className="pdf-import-button"
              type="button"
              title="Paste a patient context sheet to fill the note and open its summary"
              onClick={() => {
                pdf.setContextPasteText("");
                pdf.setShowContextPaste(true);
              }}
              disabled={isScanningPdf || pdf.applying}
            >
              <span aria-hidden="true">CTX</span>
              Paste context sheet
            </button>
            <label className="pdf-delete-option" title="Permanently delete the matching original PDF after a successful import">
              <input type="checkbox" checked={pdf.deletePdfAfterScan} onChange={event => pdf.setDeletePdfAfterScan(event.target.checked)} disabled={isScanningPdf || pdf.applying} />
              Delete after import
            </label>
            <button type="button" className="pdf-import-button" onClick={pdf.undoImport} disabled={!pdf.canUndo || pdf.applying}>Undo import</button>
            <span className="pdf-import-live" role="status" aria-live="polite">
              {pdfStatus}. {papPdfStatus}. {hstStatus}.
            </span>
          </div>

          <div className="editor-wrap">
            {!note && !interimText && (
              <div className="empty-state" aria-hidden="true">
                <span className="empty-symbol">“</span>
                <h3>Start dictating or choose a template</h3>
                <p>
                  Your note appears here as you speak. You can edit it at any
                  time.
                </p>
              </div>
            )}
            <div
              ref={noteRef}
              className="note-editor"
              contentEditable
              suppressContentEditableWarning
              onInput={() => {
                syncEditorState();
                updateEditorSelectionState();
              }}
              onKeyDown={handleNoteKeyDown}
              onKeyUp={updateEditorSelectionState}
              onMouseUp={updateEditorSelectionState}
              onBlur={rememberSelection}
              onPaste={(event) => {
                event.preventDefault();
                insertEditorText(event.clipboardData.getData("text/plain"));
              }}
              spellCheck
              role="textbox"
              aria-multiline="true"
              aria-label="Clinical note editor"
            />
            {interimText && (
              <div className="interim-transcript" aria-live="polite">
                <span className="interim-label">
                  <i aria-hidden="true" />
                  Live dictation
                </span>
                <span>{interimText}</span>
              </div>
            )}
            {matchingSuggestions.length > 0 && (
              <div className="quicktext-suggestions" role="listbox">
                <p>Quicktext suggestions</p>
                {matchingSuggestions.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => expandQuicktext(item)}
                  >
                    <code>{item.shortcut}</code>
                    <span>{item.title}</span>
                    {index === 0 && <kbd>Tab</kbd>}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div
            ref={dockRef}
            className={`dictation-dock ${isRecording ? "recording" : ""} ${
              dockCollapsed ? "collapsed" : "expanded"
            } ${dockPosition ? "custom-position" : ""} ${
              dockDragging ? "dragging" : ""
            }`}
            style={dockStyle}
            aria-label="Persistent dictation controls"
          >
            <button
              className="dock-drag-handle"
              type="button"
              onPointerDown={beginDockDrag}
              aria-label="Move dictation controls"
              title="Drag to move"
            >
              <span aria-hidden="true">•••</span>
            </button>
            <button
              className="dock-collapse-button"
              type="button"
              onClick={toggleDockCollapsed}
              aria-expanded={!dockCollapsed}
              aria-label={
                dockCollapsed
                  ? "Show full dictation controls"
                  : "Collapse dictation controls"
              }
              title={dockCollapsed ? "Show controls" : "Collapse controls"}
            >
              <span aria-hidden="true">{dockCollapsed ? "＋" : "−"}</span>
            </button>

            {dockCollapsed ? (
              <>
                <button
                  className="record-button"
                  type="button"
                  onClick={toggleRecording}
                  aria-pressed={isRecording}
                  aria-label={isRecording ? "Stop dictation" : "Start dictation"}
                  title="Start or stop dictation (`)"
                  disabled={!activeEngineSupported}
                >
                  <span className="mic-shape" aria-hidden="true" />
                </button>
                <div className="collapsed-dictation-info">
                  <strong>{formatDuration(elapsed)}</strong>
                  <span>
                    <i className="status-dot" aria-hidden="true" />
                    {isRecording
                      ? "Listening"
                      : activeEngineSupported
                        ? "Ready"
                        : "Setup"}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="dictation-state">
                  <span className="status-dot" aria-hidden="true" />
                  <div>
                    <strong>{status}</strong>
                    <span>
                      {isRecording
                        ? dictationEngine === "gpt-transcribe" ? "Audio clips are sent to OpenAI" : dictationEngine !== "chrome"
                          ? "Audio is processed in memory on this computer"
                          : "Speak naturally — punctuation is editable"
                        : activeEngineSupported
                          ? dictationEngine === "gpt-transcribe" ? "GPT Transcribe · OpenAI API" : dictationEngine === "whisper"
                            ? whisperReady
                              ? "Whisper Large-v3 unquantized · native CUDA · no API"
                              : "Connecting to native Large-v3"
                            : "Chrome offline speech pack"
                          : "Selected engine is unavailable in this browser"}
                    </span>


                    <div className="dictation-device-picker microphone-test-picker">
                      <span>Mic</span>
                      <span
                        className="selected-microphone-name"
                        title={selectedMicrophoneLabel}
                      >
                        {selectedMicrophoneLabel}
                      </span>
                      <button
                        className="microphone-test-button"
                        type="button"
                        onClick={() =>
                          microphoneTestState === "testing"
                            ? stopMicrophoneTest(true)
                            : void startMicrophoneTest()
                        }
                        disabled={isRecording}
                        aria-label={
                          microphoneTestState === "testing"
                            ? "Stop microphone test"
                            : "Test microphone"
                        }
                        title="Test microphone"
                      >
                        {microphoneTestState === "testing" ? "■" : "Test"}
                      </button>
                    </div>
                    {microphoneTestState !== "idle" && (
                      <div className={`microphone-test-inline ${microphoneTestState}`}>
                        <span className="microphone-level" aria-hidden="true">
                          <i style={{ width: `${microphoneLevel}%` }} />
                        </span>
                        <span>{microphoneTestMessage}</span>
                      </div>
                    )}
                  </div>
                </div>
                <div className="waveform" aria-hidden="true">
                  {[13, 24, 38, 22, 45, 31, 19, 39, 27, 15].map(
                    (height, index) => (
                      <i
                        key={index}
                        style={{
                          height: `${height}px`,
                          animationDelay: `${index * 80}ms`,
                        }}
                      />
                    ),
                  )}
                </div>
                <button
                  className="record-button"
                  type="button"
                  onClick={toggleRecording}
                  aria-pressed={isRecording}
                  aria-label={isRecording ? "Stop dictation" : "Start dictation"}
                  title="Start or stop dictation (`)"
                  disabled={!activeEngineSupported}
                >
                  <span className="mic-shape" aria-hidden="true" />
                </button>
                <div className="record-time">
                  <strong>{formatDuration(elapsed)}</strong>
                  <span>
                    <kbd>`</kbd> Start / stop
                  </span>
                  <button
                    className="voice-learning-button"
                    type="button"
                    onClick={openVoiceLearning}
                    disabled={!lastRecognizedPhrase || isRecording}
                    title={
                      isRecording
                        ? "Stop dictation before teaching a correction"
                        : lastRecognizedPhrase
                          ? `Teach a correction for: ${lastRecognizedPhrase}`
                          : "Dictate a phrase first"
                    }
                  >
                    Teach last phrase
                  </button>
                </div>
              </>
            )}
          </div>
        </section>
        {pdf.sections && (
          <aside className="referral-summary" aria-labelledby="referral-summary-title">
            <div className="panel-heading">
              <h2 id="referral-summary-title">{pdf.summaryTitle}</h2>
              <button type="button" className="close-button" aria-label={`Close ${pdf.summaryTitle.toLowerCase()}`} onClick={pdf.closeReferral}>×</button>
            </div>
            {pdf.summaryNote && <p className="summary-note">{pdf.summaryNote}</p>}
            <div className="referral-sections">
              {pdf.sections.map(({ field, label, value }) => {
                const token = "." + field.toLowerCase();
                const hasToken = referralTokenPattern(field).test(note);
                const action = `Fill ${token} in note`;
                return (
                  <div className="referral-section" key={field}>
                    <div className="referral-section-heading">
                      <label htmlFor={`referral-${field}`}>{label}</label>
                      <button type="button" className="pdf-import-button referral-accept" aria-label={action}
                        title={!hasToken ? `Add ${token} to the note to use this section` : action}
                        disabled={!hasToken || !value.trim()} onClick={() => pdf.acceptReferralSection(field)}>
                        <span aria-hidden="true">←</span> {token}
                      </button>
                    </div>
                    <textarea id={`referral-${field}`} rows={Math.min(6, value.split("\n").length)}
                      spellCheck={false} value={value} onChange={event => pdf.editReferralSection(field, event.target.value)} />
                  </div>
                );
              })}
            </div>
            <button type="button" className="button primary" disabled={!pdf.referralText?.trim()} onClick={async () => {
              try {
                await navigator.clipboard.writeText(pdf.referralText ?? "");
                setToast(`${pdf.summaryTitle} copied`);
              } catch { setToast("Select the summary text and copy it manually."); }
            }}>Copy summary</button>
          </aside>
        )}
      </div>

      {whisperInstallStatus.status === "update_available" &&
        !whisperUpdatePromptDismissed && (
          <div className="modal-backdrop" role="presentation">
            <div
              className="modal-card whisper-update-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="whisper-update-title"
            >
              <div className="modal-heading">
                <div>
                  <p className="eyebrow">Local speech recognition</p>
                  <h2 id="whisper-update-title">Update Whisper?</h2>
                </div>
              </div>
              <p>
                A newer verified Whisper component is available. ScribeFlow
                will download only the files that changed, verify them, and
                restart local dictation. No audio or patient data is uploaded.
              </p>
              <div className="modal-actions">
                <button
                  className="button subtle"
                  type="button"
                  onClick={() => setWhisperUpdatePromptDismissed(true)}
                >
                  No, not now
                </button>
                <button
                  className="button primary"
                  type="button"
                  onClick={() => void installWhisper()}
                >
                  Yes, update Whisper
                </button>
              </div>
            </div>
          </div>
        )}

      {showSystemCheck && (
        <div className="modal-backdrop" role="presentation">
          <div
            className="modal-card system-check-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="system-check-title"
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">This computer</p>
                <h2 id="system-check-title">System check</h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setShowSystemCheck(false)}
                aria-label="Close system check"
              >
                ×
              </button>
            </div>
            <div className="system-check-summary">
              <span className={systemIssueCount > 0 ? "attention" : "ready"}>
                {systemIssueCount > 0 ? "!" : "✓"}
              </span>
              <div>
                <strong>
                  {systemIssueCount > 0
                    ? `${systemIssueCount} item${systemIssueCount === 1 ? "" : "s"} need attention`
                    : "ScribeFlow is ready"}
                </strong>
                <small>No note text or patient data is included in this check.</small>
              </div>
              <button
                type="button"
                onClick={() => void refreshSystemCheck()}
                disabled={systemCheckRefreshing}
              >
                {systemCheckRefreshing ? "Checking..." : "Check again"}
              </button>
            </div>
            <section className="system-check-list" aria-label="System readiness">
              <div className="system-check-row ready">
                <span className="system-check-dot" aria-hidden="true">✓</span>
                <span>
                  <strong>ScribeFlow</strong>
                  <small>Version {packageInfo.version}</small>
                </span>
                <em>Installed</em>
              </div>
              <div
                className={`system-check-row ${
                  whisperInstallStatus.installed && whisperReady
                    ? "ready"
                    : "attention"
                }`}
              >
                <span className="system-check-dot" aria-hidden="true">
                  {whisperInstallStatus.installed && whisperReady ? "✓" : "!"}
                </span>
                <span>
                  <strong>Whisper</strong>
                  <small>
                    {whisperInstallStatus.installedReleaseVersion
                      ? `Version ${whisperInstallStatus.installedReleaseVersion}`
                      : whisperInstallStatus.message}
                  </small>
                </span>
                {whisperInstallStatus.installed &&
                whisperInstallStatus.status !== "installing" ? (
                  <button
                    className="system-row-action"
                    type="button"
                    disabled={whisperInstallStatus.status === "starting"}
                    onClick={() => void restartWhisper()}
                  >
                    {whisperInstallStatus.status === "starting"
                      ? "Starting…"
                      : whisperReady
                        ? "Restart Whisper"
                        : "Start Whisper"}
                  </button>
                ) : (
                  <em>{whisperReady ? "Ready" : "Needs attention"}</em>
                )}
              </div>
              <div
                className={`system-check-row ${
                  microphones.length > 0 ? "ready" : "attention"
                }`}
              >
                <span className="system-check-dot" aria-hidden="true">
                  {microphones.length > 0 ? "✓" : "!"}
                </span>
                <span>
                  <strong>Microphone</strong>
                  <small>{selectedMicrophoneLabel}</small>
                  <span className="system-microphone-meter">
                    <i style={{ width: `${microphoneLevel}%` }} />
                  </span>
                  <small className={`microphone-test-result ${microphoneTestState}`}>
                    {microphoneTestMessage}
                  </small>
                </span>
                <button
                  className="system-row-action"
                  type="button"
                  onClick={() =>
                    microphoneTestState === "testing"
                      ? stopMicrophoneTest(true)
                      : void startMicrophoneTest()
                  }
                  disabled={isRecording}
                >
                  {microphoneTestState === "testing" ? "Stop test" : "Test mic"}
                </button>
              </div>
              <div
                className={`system-check-row ${
                  sharedStorageStatus?.oneDrive ? "ready" : "attention"
                }`}
              >
                <span className="system-check-dot" aria-hidden="true">
                  {sharedStorageStatus?.oneDrive ? "✓" : "!"}
                </span>
                <span>
                  <strong>OneDrive folder</strong>
                  <small>
                    {sharedStorageStatus?.documentsRoot ||
                      "Documents\\ScribeFlow could not be checked"}
                  </small>
                </span>
                <em>{sharedStorageStatus?.oneDrive ? "Available" : "Check folder"}</em>
              </div>
              <div
                className={`system-check-row ${
                  sharedLibraryReady ? "ready" : "attention"
                }`}
              >
                <span className="system-check-dot" aria-hidden="true">
                  {sharedLibraryReady ? "✓" : "!"}
                </span>
                <span>
                  <strong>Shared library</strong>
                  <small>
                    {templates.length} templates · {quicktexts.length} quicktext ·{" "}
                    {vocabulary.length} vocabulary entries
                  </small>
                </span>
                <em>{sharedLibraryReady ? "Ready" : "Check sync"}</em>
              </div>
              <div className="system-check-row ready">
                <span className="system-check-dot" aria-hidden="true">✓</span>
                <span>
                  <strong>App updates</strong>
                  <small>
                    {sharedStorageStatus?.update?.message ||
                      "Updates are checked when ScribeFlow opens"}
                  </small>
                </span>
                <em>{sharedStorageStatus?.update?.stage || "Automatic"}</em>
              </div>
            </section>
            <div className="system-check-footer">
              <span>
                Microphone position: {dockPosition ? "Custom" : "Beside ScribeFlow"}
              </span>
              <button type="button" onClick={resetDockPosition}>
                Reset position
              </button>
            </div>
          </div>
        </div>
      )}

      {showSyncDashboard && (
        <div className="modal-backdrop" role="presentation">
          <div
            className="modal-card sync-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="shared-library-title"
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">OneDrive folder status</p>
                <h2 id="shared-library-title">Shared library</h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setShowSyncDashboard(false)}
                aria-label="Close shared library status"
              >
                ×
              </button>
            </div>
            <section className="sync-dashboard" aria-label="OneDrive sync status">
              <div className="sync-dashboard-heading">
                <span>
                  <strong>
                    {sharedStorageStatus?.oneDrive
                      ? `OneDrive folder on ${sharedStorageStatus.deviceName}`
                      : "Local Documents fallback"}
                  </strong>
                  <small>Reusable writing tools shared between your PCs</small>
                </span>
                <button
                  type="button"
                  disabled={syncRefreshing}
                  onClick={() => void refreshSharedLibraryRef.current?.(true)}
                >
                  {syncRefreshing ? "Checking..." : "Sync now"}
                </button>
              </div>
              <div className="sync-dashboard-row">
                <span className="sync-dot" aria-hidden="true" />
                <span>
                  <strong>Templates</strong>
                  <small>
                    {formatSyncTime(sharedStorageStatus?.templates.modifiedAt)}
                    {sharedStorageStatus?.templates.lastWriter
                      ? ` · ${sharedStorageStatus.templates.lastWriter}`
                      : ""}
                  </small>
                </span>
                <em>{templateStorageStatus}</em>
              </div>
              <div className="sync-dashboard-row">
                <span className="sync-dot" aria-hidden="true" />
                <span>
                  <strong>Quicktext + vocabulary</strong>
                  <small>
                    {formatSyncTime(sharedStorageStatus?.writingTools.modifiedAt)}
                    {sharedStorageStatus?.writingTools.lastWriter
                      ? ` · ${sharedStorageStatus.writingTools.lastWriter}`
                      : ""}
                  </small>
                </span>
                <em>{writingToolsStorageStatus}</em>
              </div>
              {sharedStorageStatus?.update?.message && (
                <div className="sync-dashboard-row update-row">
                  <span className="sync-dot" aria-hidden="true" />
                  <span>
                    <strong>App update</strong>
                    <small>{sharedStorageStatus.update.message}</small>
                  </span>
                  <em>{sharedStorageStatus.update.stage || "Ready"}</em>
                </div>
              )}
              {(syncConflictNotice ||
                (sharedStorageStatus &&
                  sharedStorageStatus.templates.conflicts +
                    sharedStorageStatus.writingTools.conflicts >
                    0)) && (
                <div className="sync-conflict-notice">
                  {syncConflictNotice ||
                    "Conflicting edits were preserved in the Conflicts folders."}
                </div>
              )}
              <div className="shared-library-location">
                Shared folder: <code>OneDrive\Documents\ScribeFlow</code>
                {sharedStorageStatus && (
                  <span>
                    Last checked {formatSyncTime(sharedStorageStatus.checkedAt)}
                  </span>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {showHstPaste && (
        <div className="modal-backdrop" role="presentation">
          <form
            className="modal-card hst-paste-modal"
            onSubmit={importHstResults}
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">Local HST import</p>
                <h2>Paste HST results</h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={closeHstPaste}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <p className="hst-privacy-note">
              Processed only in memory and never saved. The HST patient name
              must match the currently imported intake form.
            </p>
            <label>
              HST report text
              <textarea
                value={hstPasteText}
                onChange={(event) => setHstPasteText(event.target.value)}
                placeholder="Paste the home sleep test results here..."
                autoFocus
                spellCheck={false}
                required
              />
            </label>
            <div className="modal-actions">
              <button
                className="button subtle"
                type="button"
                onClick={closeHstPaste}
              >
                Cancel
              </button>
              <button className="button primary" type="submit">
                Prepare .hst
              </button>
            </div>
          </form>
        </div>
      )}

      {pdf.showContextPaste && (
        <div className="modal-backdrop" role="presentation">
          <form
            className="modal-card hst-paste-modal"
            onSubmit={pdf.importContextSheet}
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">Local context sheet import</p>
                <h2>Paste context sheet</h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={pdf.closeContextPaste}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <p className="hst-privacy-note">
              Processed only in memory and never saved. Paste the whole sheet,
              starting at Demographics. A sheet for a different patient starts
              a new note.
            </p>
            <label>
              Context sheet text
              <textarea
                value={pdf.contextPasteText}
                onChange={(event) => pdf.setContextPasteText(event.target.value)}
                placeholder="Paste the patient context sheet here..."
                autoFocus
                spellCheck={false}
                required
              />
            </label>
            <div className="modal-actions">
              <button
                className="button subtle"
                type="button"
                onClick={pdf.closeContextPaste}
              >
                Cancel
              </button>
              <button className="button primary" type="submit">
                Import context sheet
              </button>
            </div>
          </form>
        </div>
      )}

      {showQuicktextForm && (
        <div className="modal-backdrop" role="presentation">
          <form
            className="modal-card"
            onSubmit={addQuicktext}
            key={editingQuicktext?.id ?? "new-quicktext"}
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">Personal library</p>
                <h2>
                  {editingQuicktext ? "Edit quicktext" : "Create quicktext"}
                </h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => {
                  setShowQuicktextForm(false);
                  setEditingQuicktext(null);
                }}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <label>
              Shortcut
              <div className="shortcut-field">
                <span>.</span>
                <input
                  name="shortcut"
                  placeholder="myphrase"
                  defaultValue={editingQuicktext?.shortcut.replace(/^\./, "")}
                  required
                  autoFocus
                  pattern={"[.]?[A-Za-z0-9_\\-]+"}
                />
              </div>
            </label>
            <label>
              Name
              <input
                name="title"
                placeholder="Phrase name"
                defaultValue={editingQuicktext?.title ?? ""}
                required
              />
            </label>
            <label>
              Expanded text
              <textarea
                name="content"
                placeholder="Enter the full text that should be inserted…"
                defaultValue={editingQuicktext?.content ?? ""}
                required
              />
            </label>
            <div
              className={`modal-actions ${
                editingQuicktext ? "template-manager-actions" : ""
              }`}
            >
              {editingQuicktext && (
                <button
                  className="button danger"
                  type="button"
                  onClick={() => deleteQuicktext(editingQuicktext)}
                >
                  Delete
                </button>
              )}
              <div className="template-save-actions">
                <button
                  className="button subtle"
                  type="button"
                  onClick={() => {
                    setShowQuicktextForm(false);
                    setEditingQuicktext(null);
                  }}
                >
                  Cancel
                </button>
                <button className="button primary" type="submit">
                  {editingQuicktext ? "Save changes" : "Save quicktext"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {showVocabularyForm && (
        <div className="modal-backdrop" role="presentation">
          <form
            className="modal-card"
            onSubmit={saveVocabularyItem}
            key={
              editingVocabulary?.id ??
              (learningHeard ? `learn-${learningHeard}` : "new-vocabulary")
            }
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">
                  {learningHeard ? "Voice learning" : "Recognition filter"}
                </p>
                <h2>
                  {editingVocabulary
                    ? "Edit vocabulary term"
                    : learningHeard
                      ? "Teach voice correction"
                    : "Add vocabulary term"}
                </h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => {
                  setShowVocabularyForm(false);
                  setEditingVocabulary(null);
                  setLearningHeard("");
                }}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <label>
              Recognition may hear
              <input
                name="heard"
                placeholder="Example: met formin"
                defaultValue={editingVocabulary?.heard ?? learningHeard}
                required
                autoFocus
              />
            </label>
            <label>
              Replace with
              <input
                name="replacement"
                placeholder="Example: metformin"
                defaultValue={editingVocabulary?.replacement ?? ""}
                required
              />
            </label>
            <p className="vocabulary-help">
              {learningHeard
                ? "This correction starts working with your next dictation."
                : "Matching is case-insensitive. The preferred term is also supplied to compatible Chrome speech recognition as a specialty phrase."}
            </p>
            <div
              className={`modal-actions ${
                editingVocabulary ? "template-manager-actions" : ""
              }`}
            >
              {editingVocabulary && (
                <button
                  className="button danger"
                  type="button"
                  onClick={() => deleteVocabularyItem(editingVocabulary)}
                >
                  Remove
                </button>
              )}
              <div className="template-save-actions">
                <button
                  className="button subtle"
                  type="button"
                  onClick={() => {
                    setShowVocabularyForm(false);
                    setEditingVocabulary(null);
                    setLearningHeard("");
                  }}
                >
                  Cancel
                </button>
                <button className="button primary" type="submit">
                  {editingVocabulary
                    ? "Save term"
                    : learningHeard
                      ? "Learn correction"
                      : "Add term"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {showTemplateForm && (
        <div className="modal-backdrop" role="presentation">
          <form
            className="modal-card template-form-modal"
            onSubmit={saveTemplate}
            key={editingTemplate?.id ?? "new-template"}
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">Template manager</p>
                <h2>
                  {editingTemplate ? "Edit template" : "Create template"}
                </h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => {
                  setShowTemplateForm(false);
                  setEditingTemplate(null);
                  templateSelectionRef.current = null;
                }}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div className="template-form-fields">
              <label>
                Template name
                <input
                  name="name"
                  placeholder="Annual wellness visit"
                  defaultValue={editingTemplate?.name ?? ""}
                  required
                  autoFocus
                />
              </label>
              <label>
                Type
                <input
                  name="type"
                  placeholder="Primary care"
                  defaultValue={editingTemplate?.type ?? ""}
                  required
                />
              </label>
              <label className="full-width">
                Short description
                <input
                  name="description"
                  placeholder="What this template is used for"
                  defaultValue={editingTemplate?.description ?? ""}
                  required
                />
              </label>
              <div className="template-editor-label full-width">
                <span>Template text</span>
                <div
                  className="template-format-toolbar"
                  aria-label="Template text formatting"
                >
                  <span>Format</span>
                  <button
                    type="button"
                    aria-label="Bold template text"
                    title="Bold (Ctrl+B)"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applyTemplateFormatting("bold")}
                  >
                    <strong>B</strong>
                  </button>
                  <button
                    type="button"
                    aria-label="Underline template text"
                    title="Underline (Ctrl+U)"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applyTemplateFormatting("underline")}
                  >
                    <u>U</u>
                  </button>
                  <span className="template-field-label">PDF fields</span>
                  {pdfFieldTokens.map((field) => (
                    <button
                      className="template-field-button"
                      type="button"
                      key={field}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => insertTemplateField(field)}
                      title={`Insert ${field} at the cursor`}
                    >
                      {field}
                    </button>
                  ))}
                </div>
                <div
                  ref={templateEditorRef}
                  className="template-rich-editor"
                  contentEditable
                  suppressContentEditableWarning
                  role="textbox"
                  aria-label="Template text"
                  aria-multiline="true"
                  data-placeholder={`HISTORY\n[Enter history]\n\nASSESSMENT\n[Enter assessment]\n\nPLAN\n[Enter plan]`}
                  onMouseUp={rememberTemplateSelection}
                  onKeyUp={rememberTemplateSelection}
                  onBlur={rememberTemplateSelection}
                  onKeyDown={handleTemplateEditorKeyDown}
                  onPaste={pastePlainTextIntoTemplate}
                />
              </div>
            </div>
            <div
              className={`modal-actions ${
                editingTemplate ? "template-manager-actions" : ""
              }`}
            >
              {editingTemplate && (
                <div className="template-destructive-actions">
                  <button
                    className="button danger"
                    type="button"
                    onClick={() => deleteTemplate(editingTemplate)}
                  >
                    Delete
                  </button>
                  <button
                    className="button subtle"
                    type="button"
                    onClick={event => duplicateTemplate(event.currentTarget.form)}
                  >
                    Duplicate
                  </button>
                </div>
              )}
              <div className="template-save-actions">
                <button
                  className="button subtle"
                  type="button"
                  onClick={() => {
                    setShowTemplateForm(false);
                    setEditingTemplate(null);
                    templateSelectionRef.current = null;
                  }}
                >
                  Cancel
                </button>
                <button className="button primary" type="submit">
                  {editingTemplate ? "Save changes" : "Create template"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div className="toast" role="status">
          <span aria-hidden="true">✓</span> {toast}
        </div>
      )}
    </main>
  );
}
