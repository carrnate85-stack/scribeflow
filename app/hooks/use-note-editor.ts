"use client";
import { useCallback, useRef, useState } from "react";
import { plainTextToHtml } from "../lib/html";
import { resolveMeasurementTokens } from "../lib/pdf";
import type { PdfMeasurements } from "../lib/types";

export function useNoteEditor() {
  const [note, setNote] = useState("");
  const [noteHtml, setNoteHtml] = useState("");
  const [noteCopied, setNoteCopied] = useState(true);
  const [currentToken, setCurrentToken] = useState("");
  const [activeFormats, setActiveFormats] = useState({
    bold: false,
    underline: false,
  });
  const noteRef = useRef<HTMLDivElement | null>(null);
  const lastSelectionRef = useRef<Range | null>(null);
  const syncEditorState = useCallback(() => {
    const editor = noteRef.current;
    if (!editor) return;
    setNote(editor.innerText.replace(/\u00a0/g, " "));
    setNoteHtml(editor.innerHTML);
    setNoteCopied(false);
  }, []);

  const rememberSelection = useCallback(() => {
    const editor = noteRef.current;
    const selection = window.getSelection();
    if (!editor || !selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    if (editor.contains(range.commonAncestorContainer)) {
      lastSelectionRef.current = range.cloneRange();
    }
  }, []);

  const getCaretToken = useCallback(() => {
    const editor = noteRef.current;
    const selection = window.getSelection();
    if (!editor || !selection || selection.rangeCount === 0) return "";
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer) || !range.collapsed) {
      return "";
    }
    if (selection.focusNode?.nodeType !== Node.TEXT_NODE) return "";
    const beforeCaret =
      selection.focusNode.textContent?.slice(0, selection.focusOffset) ?? "";
    return beforeCaret.match(/(?:^|[^\w.])(\.[a-zA-Z0-9_-]*)$/)?.[1] ?? "";
  }, []);

  const shouldCapitalizeDictationStart = useCallback(() => {
    const editor = noteRef.current;
    if (!editor) return true;
    const selection = window.getSelection();
    const selectedRange =
      selection &&
      selection.rangeCount > 0 &&
      editor.contains(selection.getRangeAt(0).commonAncestorContainer)
        ? selection.getRangeAt(0)
        : lastSelectionRef.current &&
            editor.contains(lastSelectionRef.current.commonAncestorContainer)
          ? lastSelectionRef.current
          : null;

    let precedingText = editor.innerText.replace(/\u00a0/g, " ");
    if (selectedRange) {
      try {
        // Range.toString() omits BR elements. A dictated break leaves the
        // caret directly after the inserted BR.
        const { startContainer, startOffset } = selectedRange;
        const previous = startOffset === 0 ? startContainer.previousSibling : startContainer.childNodes[startOffset - 1];
        if (previous?.nodeName === "BR") return true;
        const precedingRange = document.createRange();
        precedingRange.selectNodeContents(editor);
        precedingRange.setEnd(
          selectedRange.startContainer,
          selectedRange.startOffset,
        );
        precedingText = precedingRange.toString().replace(/\u00a0/g, " ");
      } catch {
        // Fall back to the full note when a previously saved range is stale.
      }
    }

    return (
      /^\s*$/.test(precedingText) ||
      /[.!?]\s*$/.test(precedingText) ||
      /\n+\s*$/.test(precedingText)
    );
  }, []);

  const updateEditorSelectionState = useCallback(() => {
    rememberSelection();
    const editor = noteRef.current;
    const selection = window.getSelection();
    const selectedRange =
      editor && selection && selection.rangeCount > 0
        ? selection.getRangeAt(0)
        : null;

    if (
      editor &&
      selectedRange &&
      !selectedRange.collapsed &&
      editor.contains(selectedRange.commonAncestorContainer)
    ) {
      setCurrentToken((value) => (value ? "" : value));
      return;
    }

    const nextToken = getCaretToken();
    setCurrentToken((value) => (value === nextToken ? value : nextToken));
    try {
      const nextFormats = {
        bold: document.queryCommandState("bold"),
        underline: document.queryCommandState("underline"),
      };
      setActiveFormats((value) => {
        if (
          value.bold === nextFormats.bold &&
          value.underline === nextFormats.underline
        ) {
          return value;
        }
        return nextFormats;
      });
    } catch {
      setActiveFormats((value) =>
        value.bold || value.underline
          ? { bold: false, underline: false }
          : value,
      );
    }
  }, [getCaretToken, rememberSelection]);

  const insertEditorText = useCallback(
    (content: string, replaceToken = false, joinDictatedMarks = false) => {
      const editor = noteRef.current;
      if (!editor) return;

      const selection = window.getSelection();
      if (!selection) return;

      let range: Range;
      if (
        selection.rangeCount > 0 &&
        editor.contains(selection.getRangeAt(0).commonAncestorContainer)
      ) {
        range = selection.getRangeAt(0);
      } else if (
        lastSelectionRef.current &&
        editor.contains(lastSelectionRef.current.commonAncestorContainer)
      ) {
        range = lastSelectionRef.current.cloneRange();
      } else {
        range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
      }

      selection.removeAllRanges();
      selection.addRange(range);
      editor.focus();

      const token = replaceToken ? getCaretToken() : "";
      if (
        token &&
        selection.focusNode?.nodeType === Node.TEXT_NODE &&
        selection.focusOffset >= token.length
      ) {
        range.setStart(selection.focusNode, selection.focusOffset - token.length);
      }

      if (joinDictatedMarks && (/^[,.](?:\s|$)/.test(content) || content.startsWith("\n")) && range.collapsed) {
        // Attach a leading punctuation command or paragraph break to the
        // preceding clip, removing only its automatic separator.
        const container = range.startContainer;
        const before = container.nodeType === Node.TEXT_NODE && range.startOffset > 0
          ? container : container.nodeType === Node.ELEMENT_NODE
            ? container.childNodes[range.startOffset - 1] : container.previousSibling;
        if (before?.nodeType === Node.TEXT_NODE) {
          const end = before === container ? range.startOffset : before.textContent!.length;
          const prefix = before.textContent!.slice(0, end);
          const trailing = prefix.match(content.startsWith("\n") ? /[ \t\u00a0]*$/ : /[,.]?[ \t\u00a0]*$/)![0];
          if (trailing) range.setStart(before, end - trailing.length);
        }
      }
      range.deleteContents();
      const fragment = document.createDocumentFragment();
      const lines = content.split("\n");
      let finalNode: Node | null = null;
      lines.forEach((line, index) => {
        if (index > 0) {
          finalNode = document.createElement("br");
          fragment.appendChild(finalNode);
        }
        if (line) {
          finalNode = document.createTextNode(line);
          fragment.appendChild(finalNode);
        }
      });

      if (!finalNode) {
        finalNode = document.createTextNode("");
        fragment.appendChild(finalNode);
      }

      range.insertNode(fragment);
      range.setStartAfter(finalNode);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
      lastSelectionRef.current = range.cloneRange();
      syncEditorState();
      setCurrentToken("");
    },
    [getCaretToken, syncEditorState],
  );

  const setEditorText = useCallback((content: string, contentHtml?: string) => {
    const html = contentHtml || plainTextToHtml(content);
    setNote(content);
    setNoteHtml(html);
    setNoteCopied(!content.trim());
    if (noteRef.current) noteRef.current.innerHTML = html;
    lastSelectionRef.current = null;
    setCurrentToken("");
  }, []);

  const populateMeasurementTokensInNote = useCallback(
    (measurements: PdfMeasurements) => {
      const editor = noteRef.current;
      if (!editor) return false;
      const nextHtml = resolveMeasurementTokens(
        editor.innerHTML,
        measurements,
        true,
      );
      if (nextHtml === editor.innerHTML) return false;
      editor.innerHTML = nextHtml;
      lastSelectionRef.current = null;
      syncEditorState();
      return true;
    },
    [syncEditorState],
  );


  return { note, noteHtml, noteCopied, currentToken, activeFormats, setNoteCopied, setCurrentToken, noteRef, lastSelectionRef, syncEditorState, rememberSelection, getCaretToken, shouldCapitalizeDictationStart, updateEditorSelectionState, insertEditorText, setEditorText, populateMeasurementTokensInNote };
}
