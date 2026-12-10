"use client";
import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { LocalPdfFileHandle, PdfMeasurements, PdfPickerWindow } from "../lib/types";
import { extractCpapSummary, extractHstPatientName, extractHstSummary, extractPatientBirthDate, extractPdfMeasurements, extractSleepFormFields } from "../lib/pdf";
import { EncounterSession, canUndoImport, isDifferentPatient, mergePatientMeasurements } from "../lib/encounter";
import type { ImportSnapshot } from "../lib/encounter";
import type { useNoteEditor } from "./use-note-editor";
import { referralLabels } from "../lib/referral";
import { extractSmartReferral } from "../lib/smart-referral";
import { referralSections, referralSummary } from "../lib/referral-summary";
import type { ReferralField, ReferralSection } from "../lib/referral-summary";
import { fillReferralToken } from "../lib/referral-tokens";
import { readScannedReferralPage } from "../lib/referral-ocr";
import { plainTextToHtml } from "../lib/html";
import { parseContextSheet } from "../lib/context-sheet";
import { extractReferral } from "../lib/referral";
import { gptReferralAvailable, requestGptReferral, verifyGptReferral } from "../lib/gpt-referral";
import { storageKeys } from "../lib/library";

type PdfKind = "intake" | "cpap" | "referral";
/** How a referral was read. GPT readings carry their own sections; a note explains anything left out. */
type ReferralReading = { measurements: PdfMeasurements; sections?: ReferralSection[]; note?: string };
type PdfImport = {
  generation: number;
  kind: PdfKind;
  usedOcr: boolean;
  referral?: ReferralReading;
  measurements: PdfMeasurements;
  source: { name: string; size: number; sha256: string; handle: LocalPdfFileHandle | null };
};

export function usePdfImports(
  editor: ReturnType<typeof useNoteEditor>,
  setToast: (message: string) => void,
  onPatientChange: () => boolean,
) {
  const [pdfMeasurements, setPdfMeasurements] = useState<PdfMeasurements | null>(null);
  const [sections, setSections] = useState<ReferralSection[] | null>(null);
  const referralText = sections && referralSummary(sections);
  const measurementsRef = useRef<PdfMeasurements | null>(null);
  const session = useRef(new EncounterSession());
  const [pdfStatus, setPdfStatus] = useState("Choose a PDF to extract intake and sleep fields");
  const [papPdfStatus, setPapPdfStatus] = useState("Choose a PAP compliance PDF to prepare .cpap");
  const [hstStatus, setHstStatus] = useState("Paste HST results to prepare .hst");
  const [showHstPaste, setShowHstPaste] = useState(false);
  const [hstPasteText, setHstPasteText] = useState("");
  const [showContextPaste, setShowContextPaste] = useState(false);
  const [contextPasteText, setContextPasteText] = useState("");
  const [summary, setSummary] = useState<{ title: string; note: string }>({ title: "Referral summary", note: "" });
  const [deletePdfAfterScan, setDeletePdfAfterScan] = useState(true);
  const [isScanningPdf, setIsScanningPdf] = useState(false);
  const [applying, setApplying] = useState(false);
  const applyingRef = useRef(false);
  const [snapshot, setSnapshot] = useState<(ImportSnapshot & { referralField?: ReferralField }) | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const papPdfInputRef = useRef<HTMLInputElement | null>(null);
  const referralInputRef = useRef<HTMLInputElement | null>(null);
  const pickerGeneration = useRef(0);
  const smartController = useRef<AbortController | null>(null);
  const [askGptReferral, setAskGptReferral] = useState(false);
  const gptReferralAnswer = useRef<((allowed: boolean) => void) | null>(null);

  useEffect(() => () => { session.current.invalidate(); smartController.current?.abort(); }, []);

  /** Referral text leaves this PC only after the user allows it, once or as a remembered choice. */
  function gptReferralConsent(signal: AbortSignal) {
    if (window.localStorage?.getItem(storageKeys.gptReferralPermission) === "allowed") return Promise.resolve(true);
    return new Promise<boolean>(resolve => {
      const finish = (allowed: boolean) => {
        signal.removeEventListener("abort", decline);
        gptReferralAnswer.current = null;
        setAskGptReferral(false);
        resolve(allowed);
      };
      const decline = () => finish(false);
      signal.addEventListener("abort", decline, { once: true });
      gptReferralAnswer.current = finish;
      setAskGptReferral(true);
    });
  }

  function answerGptReferral(choice: "remember" | "once" | "local") {
    if (choice === "remember") window.localStorage?.setItem(storageKeys.gptReferralPermission, "allowed");
    gptReferralAnswer.current?.(choice !== "local");
  }

  async function readReferral(text: string, signal: AbortSignal, progress: (message: string) => void): Promise<ReferralReading> {
    const readLocally = async () => ({ measurements: await extractSmartReferral(text, signal, progress) });
    if (!await gptReferralAvailable(signal)) return readLocally();
    // The referral's own header rows identify the patient before anything is sent.
    let header: PdfMeasurements = {};
    try { header = extractReferral(text, []); } catch (error) {
      if (error instanceof Error && /^Multiple patient/.test(error.message)) throw error;
    }
    if (isDifferentPatient(measurementsRef.current, header)) throw new Error("Patient identity mismatch. Check the referral name and date of birth.");
    progress("Waiting for your choice about GPT…");
    const allowed = await gptReferralConsent(signal);
    signal.throwIfAborted();
    if (!allowed) return readLocally();
    let failure: string;
    try {
      progress("Reading referral with GPT. The referral text is sent to OpenAI…");
      const { fields, sections, dropped } = verifyGptReferral(text, await requestGptReferral(text, signal), header);
      const left = dropped.length
        ? ` Left out because the wording is not in the referral: ${dropped.slice(0, 4).map(entry => entry.length > 70 ? entry.slice(0, 70) + "…" : entry).join("; ")}${dropped.length > 4 ? `; and ${dropped.length - 4} more` : ""}.`
        : "";
      return { measurements: fields, sections, note: `Read by GPT. Check each section against the referral before using it.${left}` };
    } catch (error) {
      if (signal.aborted) throw error;
      failure = error instanceof Error && !(error instanceof TypeError) ? error.message : "GPT could not be reached.";
    }
    progress(`${failure} Reading locally instead…`);
    try {
      return { ...await readLocally(), note: `GPT was not used: ${failure} Read by the model on this PC instead.` };
    } catch (error) {
      if (signal.aborted) throw error;
      throw new Error(`${failure} Local reading also failed: ${error instanceof Error ? error.message : "unknown error"}`);
    }
  }

  function setMeasurements(next: PdfMeasurements | null) {
    measurementsRef.current = next;
    setPdfMeasurements(next);
  }

  function cancelPending() {
    session.current.invalidate();
    smartController.current?.abort();
    setSections(null);
    setIsScanningPdf(false);
    setSnapshot(null);
    setHstPasteText("");
    setShowHstPaste(false);
    closeContextPaste();
  }

  function reset() {
    cancelPending();
    setMeasurements(null);
    setPdfStatus("Choose a PDF to extract intake and sleep fields");
    setPapPdfStatus("Choose a PAP compliance PDF to prepare .cpap");
    setHstStatus("Paste HST results to prepare .hst");
  }

  function closeHstPaste() { setHstPasteText(""); setShowHstPaste(false); }
  function closeContextPaste() { setContextPasteText(""); setShowContextPaste(false); }

  function applyFields(incoming: PdfMeasurements, kind: "intake" | "cpap" | "hst" | "context") {
    const previous = measurementsRef.current;
    const next = mergePatientMeasurements(previous, incoming, kind);
    // Intake forms and context sheets both name the patient the note belongs to.
    const establishesPatient = kind === "intake" || kind === "context";
    const changed = establishesPatient && previous !== null && (!previous.name || isDifferentPatient(previous, incoming));
    const before = {
      text: editor.noteRef.current?.innerText || "",
      html: editor.noteRef.current?.innerHTML || "",
      measurements: previous,
    };
    if (changed && !onPatientChange()) return false;
    setMeasurements(next);
    const templateHtml = editor.noteRef.current?.innerHTML || "";
    const fields = kind === "hst" ? { hst: incoming.hst } : incoming;
    const populated = editor.populateMeasurementTokensInNote(fields);
    if (establishesPatient && !populated) {
      const lines = Object.entries(incoming)
        .filter(([key, value]) => value && ["name", "age", "gender", "height", "weight", "bmi"].includes(key))
        .map(([key, value]) => `${key === "bmi" ? "BMI" : key[0].toUpperCase() + key.slice(1)}: ${value}`);
      if (lines.length) editor.insertEditorText(`${editor.noteRef.current?.innerText.trim() ? "\n\n" : ""}MEASUREMENTS FROM ${kind === "context" ? "CONTEXT SHEET" : "PDF"}\n${lines.join("\n")}`);
    }
    if (establishesPatient) {
      setSections(null);
      const keys = ["pastMedicalHistory", "pastSurgicalHistory"] as const;
      const current = editor.noteRef.current;
      const lines: string[] = [];
      for (const key of keys) {
        const value = incoming[key];
        if (!value || new RegExp(`\\.${key}\\b`, "i").test(templateHtml)) continue;
        const line = `${referralLabels[key]}: ${value}`;
        if (!(`\n${current?.innerText || ""}\n`).includes(`\n${line}\n`)) lines.push(line);
      }
      if (current && lines.length) {
        const addition = (current.innerText.trim() ? "\n\n" : "") + lines.join("\n");
        editor.setEditorText(current.innerText + addition, current.innerHTML + plainTextToHtml(addition));
      }
    }
    setSnapshot(changed ? null : { generation: session.current.current, before, afterHtml: editor.noteRef.current?.innerHTML || "" });
    if (kind === "intake" || changed) {
      setPapPdfStatus("Choose a PAP compliance PDF to prepare .cpap");
      setHstStatus("Paste HST results to prepare .hst");
      closeHstPaste();
    }
    return true;
  }

  function importContextSheet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isScanningPdf || applyingRef.current) return;
    let parsed: ReturnType<typeof parseContextSheet>;
    try {
      parsed = parseContextSheet(contextPasteText);
    } catch (error) {
      const message = error instanceof Error ? error.message : "This context sheet could not be read";
      setPdfStatus(message); setToast(message); return;
    }
    if (!applyFields(parsed.fields, "context")) {
      setPdfStatus("Context sheet not imported; current note kept");
      return;
    }
    const blank = parsed.missing.length ? `Blank on this sheet: ${parsed.missing.join(", ")}.` : "";
    setSummary({ title: "Context sheet summary", note: blank });
    setSections(parsed.sections);
    setPdfStatus(`Context sheet imported with ${parsed.sections.length} sections${blank ? `. ${blank.slice(0, -1)}` : ""}`);
    // A sheet with several visits also carries the latest sleep study and PAP compliance.
    if (parsed.fields.hst) setHstStatus("HST summary ready for .hst");
    if (parsed.fields.cpap) setPapPdfStatus("PAP compliance summary ready for .cpap");
    setToast("Context sheet imported");
    closeContextPaste();
  }

  function editReferralSection(field: ReferralField, value: string) {
    setSections(previous => previous?.map(section => section.field === field ? { ...section, value } : section) ?? null);
  }

  function acceptReferralSection(field: ReferralField) {
    const note = editor.noteRef.current;
    const section = sections?.find(item => item.field === field);
    if (!note || !section?.value.trim()) return;
    const before = { text: note.innerText, html: note.innerHTML, measurements: measurementsRef.current };
    if (!fillReferralToken(note, field, section.value.trim())) return;
    editor.syncEditorState();
    editor.setCurrentToken("");
    setSnapshot({ generation: session.current.current, before, afterHtml: note.innerHTML, referralField: field });
    setToast(`${section.label} added to the note`);
  }

  function undoImport() {
    if (!canUndoImport(snapshot, session.current.current, editor.noteRef.current?.innerHTML || "")) {
      setToast("The note has changed since import. Undo is no longer available.");
      return;
    }
    editor.setEditorText(snapshot!.before.text, snapshot!.before.html);
    setSnapshot(null);
    if (snapshot!.referralField) {
      setToast(`Restored .${snapshot!.referralField.toLowerCase()} in the note`);
      return;
    }
    setMeasurements(snapshot!.before.measurements);
    setSections(null);
    setPdfStatus("Import undone; original file deletion cannot be undone");
    setPapPdfStatus("Imported fields restored to their previous values");
    setHstStatus("Imported fields restored to their previous values");
    setToast("Import undone. Any deleted original PDF remains deleted.");
  }

  function importHstResults(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const current = measurementsRef.current;
    const hstName = extractHstPatientName(hstPasteText);
    const identity = { name: hstName, dateOfBirth: extractPatientBirthDate(hstPasteText)?.date };
    if (!current?.name || !hstName || isDifferentPatient(current, identity)) {
      const message = !current?.name ? "HST not imported — current intake name is required"
        : !hstName ? "HST not imported — patient name could not be verified"
        : "Patient identity mismatch — check the name and date of birth on the HST";
      setHstStatus(message); setToast(message); return;
    }
    const summary = extractHstSummary(hstPasteText);
    if (!summary) { setHstStatus("No supported HST metrics were found"); return; }
    applyFields({ ...identity, hst: summary }, "hst");
    setHstStatus("HST summary ready for .hst");
    setToast("HST summary is ready"); closeHstPaste();
  }

  async function processPdfFile(file: File, handle: LocalPdfFileHandle | null, kind: PdfKind, generation: number) {
    if (!session.current.accepts(generation)) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) { setToast("Choose a PDF file"); return; }
    if (file.size > 25 * 1024 * 1024) { setToast("PDF must be smaller than 25 MB"); return; }
    if (kind === "referral") setSections(null);
    const deleteOriginal = deletePdfAfterScan;
    setIsScanningPdf(true);
    const updateStatus = kind === "cpap" ? setPapPdfStatus : setPdfStatus;
    updateStatus("Reading PDF locally...");
    let bytes: Uint8Array<ArrayBuffer> | null = null;
    let task: PDFDocumentLoadingTask | null = null;
    let document: PDFDocumentProxy | null = null;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
      let sha256 = "";
      if (deleteOriginal) {
        const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
        sha256 = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
        digest.fill(0);
      }
      if (!session.current.accepts(generation)) return;
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      task = pdfjs.getDocument({ data: bytes });
      document = await task.promise;
      const pages: string[] = [];
      let usedOcr = false;
      for (let n = 1; n <= document.numPages; n++) {
        if (!session.current.accepts(generation)) return;
        const page = await document.getPage(n);
        const text = await page.getTextContent();
        let pageText = text.items.map(item => "str" in item ? `${item.str}${item.hasEOL ? "\n" : " "}` : "").join("");
        if (kind === "referral" && pageText.trim().length < 180) {
          // Faxed pages can have a searchable page number over a full-page scan.
          const ops = await page.getOperatorList();
          const hasImage = ops.fnArray.some(op => op === pdfjs.OPS.paintImageXObject || op === pdfjs.OPS.paintInlineImageXObject);
          if (hasImage) {
            if (!session.current.accepts(generation)) return;
            updateStatus(`Reading scanned referral page ${n} of ${document.numPages} locally…`);
            pageText = await readScannedReferralPage(page);
            usedOcr = true;
          }
        }
        pages.push(pageText);
        page.cleanup();
      }
      const text = pages.join("\n"); pages.fill("");
      if (!session.current.accepts(generation)) return;
      const controller = new AbortController();
      if (kind === "referral") smartController.current = controller;
      const referral = kind === "referral" ? await readReferral(text, controller.signal, updateStatus) : undefined;
      const measurements = referral ? referral.measurements
        : kind === "intake" ? extractPdfMeasurements(text)
        : { cpap: extractCpapSummary(text), ...extractSleepFormFields(text) };
      if (!session.current.accepts(generation)) return;
      if (kind === "intake" && !measurements.name) throw new Error("Patient name could not be verified. The PDF was not imported or deleted.");
      if (kind === "cpap" && !measurements.cpap && !measurements.ess && !measurements.sleepQuestionnaire) throw new Error("No PAP compliance data or follow-up questionnaires were found. Image-only reports will need OCR.");
      await applyImport({ generation, kind, usedOcr, referral, measurements, source: { name: file.name, size: file.size, sha256, handle } }, deleteOriginal);
    } catch (error) {
      if (session.current.accepts(generation)) {
        const message = error instanceof Error ? error.message : "This PDF could not be read";
        updateStatus(message); setToast(message);
      }
    } finally {
      try { bytes?.fill(0); } catch { /* PDF.js may transfer and detach this buffer. */ }
      await Promise.allSettled([Promise.resolve().then(() => document?.cleanup()), Promise.resolve().then(() => task?.destroy())]);
      if (session.current.accepts(generation)) { smartController.current = null; setIsScanningPdf(false); }
    }
  }

  async function applyImport(imported: PdfImport, deleteOriginal: boolean) {
    if (applyingRef.current || !session.current.accepts(imported.generation)) return;
    applyingRef.current = true; setApplying(true);
    const updateStatus = imported.kind === "cpap" ? setPapPdfStatus : setPdfStatus;
    try {
      if (imported.kind === "referral") {
        if (isDifferentPatient(measurementsRef.current, imported.measurements)) throw new Error("Patient identity mismatch. Check the referral name and date of birth.");
        const next = imported.referral?.sections ?? referralSections(imported.measurements);
        setSummary({ title: "Referral summary", note: imported.referral?.note ?? "" });
        setSections(next);
      } else if (!applyFields(imported.measurements, imported.kind)) {
        updateStatus("Import cancelled; current note and original PDF kept");
        return;
      }
      let message = imported.kind === "cpap" ? "PAP compliance summary ready for .cpap" : "PDF fields imported";
      if (imported.kind === "cpap" && (imported.measurements.ess || imported.measurements.sleepQuestionnaire)) {
        const tokens = Object.entries(imported.measurements).filter(([, value]) => value).map(([key]) => "." + key.toLowerCase());
        message = "PAP follow-up ready for " + tokens.join(", ");
      }
      if (imported.kind === "referral") {
        message = imported.referral?.sections ? "Referral read by GPT. Sections ready to accept or copy" : "Referral sections ready to accept or copy";
        if (!imported.measurements.name) message += ". Patient name unavailable";
        if (imported.usedOcr) message += ". Read by OCR; check names and doses against the scan";
      }
      if (deleteOriginal && session.current.accepts(imported.generation)) {
        let deleted = false;
        const { handle, ...source } = imported.source;
        try {
          if (handle?.remove) {
            const permission = await handle.requestPermission?.({ mode: "readwrite" });
            if ((!handle.requestPermission || permission === "granted") && session.current.accepts(imported.generation)) {
              // The user may have replaced the file during import.
              const current = await handle.getFile();
              const currentBytes = new Uint8Array(await current.arrayBuffer());
              try {
                const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", currentBytes));
                const sha256 = Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
                hash.fill(0);
                if (current.name !== source.name || current.size !== source.size || sha256 !== source.sha256) {
                  throw new Error("The original PDF changed during import");
                }
                if (session.current.accepts(imported.generation)) { await handle.remove(); deleted = true; }
              } finally { currentBytes.fill(0); }
            }
          }
          if (!deleted && session.current.accepts(imported.generation)) {
            const response = await fetch("http://127.0.0.1:43111/files/delete-uploaded-pdf", {
              method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(source),
              redirect: "error",
              signal: AbortSignal.timeout(10000),
            });
            deleted = response.ok;
          }
        } catch { deleted = false; }
        message += deleted ? ". Original PDF permanently deleted." : ". Original PDF could not be deleted.";
      } else message += ". Original PDF kept.";
      if (session.current.accepts(imported.generation)) { updateStatus(message); setToast(message); }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Import could not be applied";
      updateStatus(message);
      setToast(message);
    } finally { applyingRef.current = false; setApplying(false); }
  }

  async function choosePdf(kind: PdfKind = "intake") {
    if (isScanningPdf || applyingRef.current) return;
    const generation = session.current.current;
    pickerGeneration.current = generation;
    const picker = (window as PdfPickerWindow).showOpenFilePicker;
    if (!picker) { ({ intake: pdfInputRef, cpap: papPdfInputRef, referral: referralInputRef }[kind]).current?.click(); return; }
    try {
      const [handle] = await picker({ multiple: false, types: [{ description: "PDF documents", accept: { "application/pdf": [".pdf"] } }] });
      if (handle && session.current.accepts(generation)) await processPdfFile(await handle.getFile(), handle, kind, generation);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError") && session.current.accepts(generation)) setToast("The PDF picker could not be opened");
    }
  }

  function upload(event: ChangeEvent<HTMLInputElement>, kind: PdfKind) {
    const file = event.currentTarget.files?.[0]; event.currentTarget.value = "";
    if (file) void processPdfFile(file, null, kind, pickerGeneration.current);
  }

  return { pdfMeasurements, referralText, sections, summaryTitle: summary.title, summaryNote: summary.note, closeReferral: () => setSections(null), editReferralSection, acceptReferralSection, pdfStatus, papPdfStatus, hstStatus, showHstPaste, setShowHstPaste, hstPasteText, setHstPasteText,
    showContextPaste, setShowContextPaste, contextPasteText, setContextPasteText, closeContextPaste, importContextSheet,
    askGptReferral, answerGptReferral,
    deletePdfAfterScan, setDeletePdfAfterScan, isScanningPdf, pdfInputRef, papPdfInputRef, referralInputRef, applying,
    reset, cancelPending, closeHstPaste, importHstResults, choosePdf, undoImport,
    canUndo: Boolean(snapshot && snapshot.afterHtml === editor.noteHtml),
    handlePdfUpload: (event: ChangeEvent<HTMLInputElement>) => upload(event, "intake"),
    handlePapPdfUpload: (event: ChangeEvent<HTMLInputElement>) => upload(event, "cpap"),
    handleReferralUpload: (event: ChangeEvent<HTMLInputElement>) => upload(event, "referral"),
  };
}
