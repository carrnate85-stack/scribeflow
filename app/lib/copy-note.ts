export type NoteContent = { text: string; html: string };

/** Tracks final transcription through insertion, including errors and out-of-order replies. */
export class DictationWork {
  private pending = new Map<Promise<unknown>, number>();
  private failures = new Set<number>();
  track<T>(work: Promise<T>, session: number): Promise<T> {
    this.pending.set(work, session);
    void work.then(
      () => this.pending.delete(work),
      () => { this.failures.add(session); this.pending.delete(work); },
    );
    return work;
  }
  hasPending(session: number) { return [...this.pending.values()].includes(session); }
  clearFailures(session: number) { this.failures.delete(session); }
  async finish(session: number) {
    while (this.hasPending(session)) {
      await Promise.allSettled([...this.pending].filter(([, id]) => id === session).map(([work]) => work));
    }
    if (this.failures.has(session)) throw new Error("Some dictation could not be transcribed. Review the note, then copy again.");
  }
}

export async function finishAndCopyNote(options: {
  finish: () => Promise<void>;
  isCurrent: () => boolean;
  read: () => NoteContent;
  write: (content: NoteContent) => Promise<void>;
  markCopied: () => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    if (options.signal?.aborted) return false;
    await Promise.race([
      options.finish(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Dictation is taking too long. Nothing was copied; review the note and try again.")), options.timeoutMs ?? 65000);
        abort = () => reject(new Error("Copy cancelled because the note changed."));
        options.signal?.addEventListener("abort", abort, { once: true });
      }),
    ]);
  } finally {
    clearTimeout(timer);
    if (abort) options.signal?.removeEventListener("abort", abort);
  }
  if (!options.isCurrent()) return false;
  const content = options.read();
  if (!content.text.trim()) throw new Error("There is no note to copy yet.");
  await options.write(content);
  // Edits or a new patient during clipboard I/O must never mark new text copied.
  if (!options.isCurrent() || options.read().html !== content.html) return false;
  options.markCopied();
  return true;
}
