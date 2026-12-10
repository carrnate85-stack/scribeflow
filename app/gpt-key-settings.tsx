"use client";
import { useEffect, useRef, useState } from "react";

export function GptPermissionDialog({ onAllow, onCancel }: {
  onAllow: (remember: boolean) => void; onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} className="modal-card whisper-update-modal gpt-permission-dialog"
      aria-labelledby="gpt-permission-title" onCancel={onCancel}>
      <h2 id="gpt-permission-title">Allow GPT Transcribe?</h2>
      <p>OpenAI receives dictation audio and vocabulary hints, including any patient information they contain.</p>
      <div className="modal-actions">
        <button type="button" className="button subtle" onClick={onCancel}>Cancel</button>
        <button type="button" className="button subtle" onClick={() => onAllow(false)}>Allow this session</button>
        <button type="button" className="button primary" onClick={() => onAllow(true)}>Remember on this device</button>
      </div>
    </dialog>
  );
}

export function GptReferralDialog({ onAnswer }: { onAnswer: (choice: "remember" | "once" | "local") => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} className="modal-card whisper-update-modal gpt-permission-dialog"
      aria-labelledby="gpt-referral-title" onCancel={() => onAnswer("local")}>
      <h2 id="gpt-referral-title">Read this referral with GPT?</h2>
      <p>OpenAI receives the full text of the referral, including the patient&apos;s name, date of birth and health information, using your API billing. Reading locally keeps it on this PC.</p>
      <div className="modal-actions">
        <button type="button" className="button subtle" onClick={() => onAnswer("local")}>Read locally</button>
        <button type="button" className="button subtle" onClick={() => onAnswer("once")}>Use GPT this time</button>
        <button type="button" className="button primary" onClick={() => onAnswer("remember")}>Always use GPT on this device</button>
      </div>
    </dialog>
  );
}

export function GptKeySettings({ configured, onConfigured, onCancel, onForget, disabled }: {
  onForget: () => void;
  onCancel: () => void;
  configured: boolean; onConfigured: (value: boolean) => void; disabled: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function update(key: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("http://127.0.0.1:43111/gpt/key", {
        method: "PUT", body: key, signal: AbortSignal.timeout(10000),
      });
      const result = await response.json() as { configured: boolean; error?: string };
      if (!response.ok) throw new Error(result.error || "Could not save the API key.");
      if (input.current) input.current.value = "";
      onConfigured(result.configured);
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof TypeError) && !(cause instanceof SyntaxError)
        ? cause.message : "Reopen ScribeFlow using its shortcut to connect to the local key service.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="whisper-setup-banner gpt-key-settings" onSubmit={event => {
      event.preventDefault();
      const value = input.current?.value.trim();
      if (value && !disabled && !busy) void update(value);
    }}>
      <div>
        <strong>GPT Transcribe</strong>
        <span>Audio and vocabulary hints go to OpenAI using your API billing.</span>
        {error && <span role="alert">{error}</span>}
      </div>
      <fieldset disabled={disabled || busy}>
            <input type="password" ref={input} autoComplete="off" aria-label="OpenAI API key"
              placeholder="OpenAI API key" required maxLength={1024} spellCheck={false} />
            <button className="button primary" type="submit">{busy ? "Saving…" : "Save key"}</button>
            {configured && <>
              <button className="button subtle" type="button" onClick={onForget}>Forget GPT permissions</button>
              <button className="button subtle" type="button" onClick={() => void update("")}>Remove key</button>
              <button className="button subtle" type="button" onClick={onCancel}>Cancel</button>
            </>}
      </fieldset>
    </form>
  );
}
