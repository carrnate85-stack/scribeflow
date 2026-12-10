"use client";
import { useEffect, useMemo, type RefObject } from "react";
import { dotPhrasePattern, tokenRanges } from "../lib/referral-tokens";

const highlightName = "unfilled-dot-phrase";

/**
 * Marks dot phrases that are still waiting in the note and returns how many there are.
 * The marks are painted over the text. The note, and whatever is copied from it, stay unchanged.
 */
export function useDotPhraseHighlight(noteRef: RefObject<HTMLElement | null>, note: string, tokens: readonly string[]) {
  const key = tokens.join("\n");
  const pattern = useMemo(() => dotPhrasePattern(key.split("\n")), [key]);

  useEffect(() => {
    const editor = noteRef.current;
    if (!editor || !pattern || typeof Highlight === "undefined" || !CSS.highlights) return;
    const highlights = CSS.highlights;
    let frame = 0;
    const mark = () => {
      frame = 0;
      highlights.set(highlightName, new Highlight(...tokenRanges(editor, pattern)));
    };
    mark();
    // Typing, dictation, imports and templates all change the note. Each change is re-marked once per frame.
    const observer = new MutationObserver(() => { frame ||= requestAnimationFrame(mark); });
    observer.observe(editor, { childList: true, characterData: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      highlights.delete(highlightName);
    };
  }, [noteRef, pattern]);

  return useMemo(() => (pattern ? note.match(pattern)?.length ?? 0 : 0), [note, pattern]);
}
