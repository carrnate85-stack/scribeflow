"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { VocabularyItem, DictationEngine, MicrophoneOption, MicrophoneTestState, WhisperInstallStatus, Recognition, SpeechRecognitionOptions } from "../lib/types";
import { storageKeys } from "../lib/library";
import { applySpokenPunctuation, applyVocabularyCorrections, encodePcm16Wav, resampleAudio } from "../lib/dictation";
import { DictationWork } from "../lib/copy-note";
import { configureLocalTranscription, cleanLocalTranscript } from "../lib/local-transcription";
import type { useNoteEditor } from "./use-note-editor";

export function useDictation(editor: ReturnType<typeof useNoteEditor>, vocabulary: VocabularyItem[], setToast: (message: string) => void, copyingRef: RefObject<boolean>) {
  const { insertEditorText, shouldCapitalizeDictationStart } = editor;
  const [isRecording, setIsRecording] = useState(false);
  const [dictationEngine, setDictationEngine] =
    useState<DictationEngine>("whisper");
  const [microphones, setMicrophones] = useState<MicrophoneOption[]>([]);
  const [selectedMicrophoneId, setSelectedMicrophoneId] = useState("default");
  const [microphoneTestState, setMicrophoneTestState] =
    useState<MicrophoneTestState>("idle");
  const [microphoneLevel, setMicrophoneLevel] = useState(0);
  const [microphoneTestMessage, setMicrophoneTestMessage] = useState(
    "Test your microphone before dictating",
  );
  const [elapsed, setElapsed] = useState(0);
  const [recordingStatus, setStatus] = useState("Ready");
  const [lastRecognizedPhrase, setLastRecognizedPhrase] = useState("");
  const [interimText, setInterimText] = useState("");
  const [speechSupported, setSpeechSupported] = useState(true);
  const [whisperSupported, setWhisperSupported] = useState(true);
  const [whisperReady, setWhisperReady] = useState(false);
  const [gptReady, setGptReady] = useState<boolean | null>(null);
  const [billingBlocked, setBillingBlocked] = useState(false);
  const gptPermission = useRef(false);
  const [askGptPermission, setAskGptPermission] = useState(false);
  const hasGptPermission = useCallback(() => gptPermission.current ||
    window.localStorage.getItem(storageKeys.gptPermission) === "allowed", []);
  const resetGptPermission = useCallback((forget = false) => {
    gptPermission.current = false;
    setAskGptPermission(false);
    if (forget) window.localStorage.removeItem(storageKeys.gptPermission);
  }, []);
  const cloud = dictationEngine === "gpt-transcribe";
  const engineName = cloud ? "GPT Transcribe" : "Whisper";
  const localReady = cloud ? gptReady === true : whisperReady;
  useEffect(() => {
    if (!cloud) return;
    const controller = new AbortController();
    fetch("http://127.0.0.1:43111/gpt/key", { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Key service unavailable");
        const state = await response.json() as { configured?: boolean; billingBlocked?: boolean };
        if (!controller.signal.aborted) {
          setGptReady(state.configured === true);
          setBillingBlocked(state.billingBlocked === true);
        }
      }).catch(() => { if (!controller.signal.aborted) setGptReady(false); });
    return () => controller.abort();
  }, [cloud]);
  const [whisperConnectionError, setWhisperConnectionError] = useState("");
  const [whisperProgress, setWhisperProgress] = useState(0);
  const [whisperInstallStatus, setWhisperInstallStatus] =
    useState<WhisperInstallStatus>({
      status: "checking",
      installed: false,
      message: "Checking Whisper on this computer.",
    });
  const [whisperUpdatePromptDismissed, setWhisperUpdatePromptDismissed] =
    useState(false);
  const [pendingTranscriptions, setPendingTranscriptions] = useState(0);
  const [startingRecording, setStartingRecording] = useState(false);
  const startingRecordingRef = useRef(false);
  const dictationWork = useRef(new DictationWork());
  const recognitionRef = useRef<Recognition | null>(null);
  const whisperLoadPromiseRef = useRef<Promise<void> | null>(null);
  const whisperResultHandlerRef = useRef<
    (text: string, session: number) => void
  >(() => undefined);
  const whisperStreamRef = useRef<MediaStream | null>(null);
  const whisperAudioContextRef = useRef<AudioContext | null>(null);
  const whisperSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const whisperProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const whisperMuteRef = useRef<GainNode | null>(null);
  const whisperChunksRef = useRef<Float32Array[]>([]);
  const whisperSampleCountRef = useRef(0);
  const whisperSampleRateRef = useRef(16000);
  const whisperLastVoiceAtRef = useRef(0);
  const whisperHasSpeechRef = useRef(false);
  const whisperJobIdRef = useRef(0);
  const whisperPendingJobsRef = useRef(0);
  const whisperSessionRef = useRef(0);
  const whisperCaptureRef = useRef(0);
  const whisperSegmentRef = useRef(0);
  const whisperPreviewInFlightRef = useRef(false);
  const whisperLastPreviewSampleCountRef = useRef(0);
  const whisperFinalSequenceRef = useRef(0);
  const whisperNextCommitRef = useRef(1);
  const whisperFinalResultsRef = useRef(
    new Map<number, { text: string; session: number }>(),
  );
  const isRecordingRef = useRef(false);
  const interimTranscriptRef = useRef("");
  const shouldRestartRef = useRef(false);
  const microphoneTestSourceRef =
    useRef<MediaStreamAudioSourceNode | null>(null);
  const microphoneTestStreamRef = useRef<MediaStream | null>(null);
  const microphoneTestContextRef = useRef<AudioContext | null>(null);
  const microphoneTestAnimationRef = useRef<number | null>(null);
  const microphoneTestTimerRef = useRef<number | null>(null);
  const microphoneTestPeakRef = useRef(0);
  const microphoneTestSessionRef = useRef(0);
  const status = cloud && !gptReady
    ? "Enter your OpenAI API key"
    : cloud && billingBlocked ? "GPT paused for billing"
    : dictationEngine === "whisper" && !whisperReady
    ? whisperConnectionError || (whisperInstallStatus.status === "installing" ? "Installing Whisper locally"
      : whisperInstallStatus.installed ? "Starting local Whisper" : "Whisper installation recommended"
    )
    : recordingStatus;
  const refreshMicrophones = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const audioInputs = devices.filter(
        (device) => device.kind === "audioinput",
      );
      setMicrophones(
        audioInputs.map((device, index) => ({
          deviceId: device.deviceId,
          label: device.label || `Microphone ${index + 1}`,
        })),
      );
      setSelectedMicrophoneId((current) => {
        if (
          current === "default" ||
          audioInputs.some((device) => device.deviceId === current)
        ) {
          return current;
        }
        window.localStorage.setItem(storageKeys.microphoneId, "default");
        return "default";
      });
    } catch {
      setMicrophones([]);
    }
  }, []);

  const releaseMicrophoneTest = useCallback(() => {
    if (microphoneTestAnimationRef.current !== null) {
      window.cancelAnimationFrame(microphoneTestAnimationRef.current);
      microphoneTestAnimationRef.current = null;
    }
    if (microphoneTestTimerRef.current !== null) {
      window.clearTimeout(microphoneTestTimerRef.current);
      microphoneTestTimerRef.current = null;
    }
    microphoneTestSourceRef.current?.disconnect();
    microphoneTestSourceRef.current = null;
    microphoneTestStreamRef.current
      ?.getTracks()
      .forEach((track) => track.stop());
    microphoneTestStreamRef.current = null;
    void microphoneTestContextRef.current?.close();
    microphoneTestContextRef.current = null;
  }, []);

  const stopMicrophoneTest = useCallback(
    (showResult = true) => {
      const heardSpeech = microphoneTestPeakRef.current >= 8;
      microphoneTestSessionRef.current += 1;
      releaseMicrophoneTest();
      setMicrophoneLevel(0);
      if (!showResult) {
        setMicrophoneTestState("idle");
        setMicrophoneTestMessage("Test your microphone before dictating");
        return;
      }
      setMicrophoneTestState(heardSpeech ? "heard" : "quiet");
      setMicrophoneTestMessage(
        heardSpeech
          ? "Microphone is working"
          : "No clear sound detected — check the selected microphone",
      );
    },
    [releaseMicrophoneTest],
  );

  const startMicrophoneTest = useCallback(async () => {
    if (isRecording) {
      setToast("Stop dictation before testing the microphone");
      return;
    }
    releaseMicrophoneTest();
    const testSession = ++microphoneTestSessionRef.current;
    microphoneTestPeakRef.current = 0;
    setMicrophoneLevel(0);
    setMicrophoneTestState("testing");
    setMicrophoneTestMessage("Speak normally for a few seconds");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          deviceId:
            selectedMicrophoneId === "default"
              ? undefined
              : { exact: selectedMicrophoneId },
        },
        video: false,
      });
      if (testSession !== microphoneTestSessionRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      await refreshMicrophones();
      const audioContext = new AudioContext();
      await audioContext.resume();
      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      microphoneTestStreamRef.current = stream;
      microphoneTestContextRef.current = audioContext;
      microphoneTestSourceRef.current = source;
      const levels = new Uint8Array(analyser.fftSize);
      const updateLevel = () => {
        analyser.getByteTimeDomainData(levels);
        let energy = 0;
        levels.forEach((sample) => {
          const centered = (sample - 128) / 128;
          energy += centered * centered;
        });
        const rms = Math.sqrt(energy / levels.length);
        const level = Math.min(100, Math.round(rms * 360));
        microphoneTestPeakRef.current = Math.max(
          microphoneTestPeakRef.current,
          level,
        );
        setMicrophoneLevel(level);
        microphoneTestAnimationRef.current =
          window.requestAnimationFrame(updateLevel);
      };
      updateLevel();
      microphoneTestTimerRef.current = window.setTimeout(
        () => stopMicrophoneTest(true),
        8000,
      );
    } catch (error) {
      if (testSession !== microphoneTestSessionRef.current) return;
      releaseMicrophoneTest();
      setMicrophoneLevel(0);
      setMicrophoneTestState("failed");
      setMicrophoneTestMessage(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "Allow microphone access, then test again"
          : "Microphone test could not start",
      );
    }
  }, [
    setToast,
    isRecording,
    refreshMicrophones,
    releaseMicrophoneTest,
    selectedMicrophoneId,
    stopMicrophoneTest,
  ]);

  useEffect(
    () => () => {
      microphoneTestSessionRef.current += 1;
      releaseMicrophoneTest();
    },
    [releaseMicrophoneTest],
  );

  useEffect(() => {
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.addEventListener) return;
    mediaDevices.addEventListener("devicechange", refreshMicrophones);
    return () =>
      mediaDevices.removeEventListener("devicechange", refreshMicrophones);
  }, [refreshMicrophones]);

  useEffect(() => {
    isRecordingRef.current = isRecording;
  }, [isRecording]);

  useEffect(() => {
    if (!isRecording) return;
    const timer = window.setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  useEffect(() => {
    // Read browser capabilities and device-local preferences after hydration.
    const timer = window.setTimeout(() => {
    const storedDictationEngine = window.localStorage.getItem(
      storageKeys.dictationEngine,
    );
    const storedMicrophoneId = window.localStorage.getItem(
      storageKeys.microphoneId,
    );
    setSpeechSupported(
      Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
    );
    setWhisperSupported(
      Boolean(navigator.mediaDevices && "AudioContext" in window),
    );
    if (
      storedDictationEngine === "whisper" ||
      storedDictationEngine === "gpt-transcribe" ||
      storedDictationEngine === "chrome"
    ) {
      setDictationEngine(storedDictationEngine);
    }
    if (storedMicrophoneId) {
      setSelectedMicrophoneId(storedMicrophoneId);
    }
    void refreshMicrophones();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [setToast, refreshMicrophones]);

  const formatRecognizedSpeech = useCallback(
    (text: string, capitalizeStart = true) =>
      applySpokenPunctuation(
        applyVocabularyCorrections(text, vocabulary),
        capitalizeStart,
      ),
    [vocabulary],
  );

  const insertDictatedText = useCallback((formatted: string) => {
    if (formatted) insertEditorText(formatted.endsWith("\n") ? formatted : formatted + " ", false, true);
  }, [insertEditorText]);

  useEffect(() => {
    whisperResultHandlerRef.current = (rawText, session) => {
      if (session !== whisperSessionRef.current) return;
      const text = cleanLocalTranscript(rawText, dictationEngine);
      if (!text) return;
      setLastRecognizedPhrase(text.slice(-240));
      const formatted = formatRecognizedSpeech(
        text,
        shouldCapitalizeDictationStart(),
      );
      insertDictatedText(formatted);
      setInterimText(formatted);
      window.setTimeout(() => setInterimText(""), 900);
    };
  }, [
    dictationEngine,
    formatRecognizedSpeech,
    insertDictatedText,
    shouldCapitalizeDictationStart,
  ]);

  const ensureWhisperWorker = useCallback(() => {
    if (cloud) return gptReady && hasGptPermission() ? Promise.resolve() : Promise.reject(new Error("Save your API key and allow sending dictation audio to OpenAI first."));
    if (whisperReady) {
      return Promise.resolve();
    }
    if (whisperLoadPromiseRef.current) {
      return whisperLoadPromiseRef.current;
    }

    whisperLoadPromiseRef.current = fetch("http://127.0.0.1:43112/", {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error("The native Whisper service is not ready");
        }
        setWhisperReady(true);
        setWhisperConnectionError("");
        setWhisperProgress(100);
      })
      .catch((error) => {
        setWhisperReady(false);
        whisperLoadPromiseRef.current = null;
        throw error;
      });

    return whisperLoadPromiseRef.current;
  }, [whisperReady, cloud, gptReady, hasGptPermission]);

  const refreshWhisperInstallStatus = useCallback(async () => {
    try {
      const response = await fetch(
        "http://127.0.0.1:43111/whisper/install-status",
        { cache: "no-store" },
      );
      if (!response.ok) throw new Error("Whisper status is unavailable");
      const payload = (await response.json()) as WhisperInstallStatus;
      setWhisperInstallStatus(payload);
      if (payload.status !== "update_available") setWhisperUpdatePromptDismissed(false);
    } catch {
      setWhisperInstallStatus({
        status: "failed",
        installed: false,
        message:
          "ScribeFlow could not check Whisper. Close and reopen ScribeFlow, then try again.",
      });
    }
  }, []);

  const installWhisper = useCallback(async () => {
    setWhisperUpdatePromptDismissed(false);
    setWhisperInstallStatus({
      status: "installing",
      installed: false,
      message:
        "Starting the verified Whisper download. Keep ScribeFlow open.",
    });
    try {
      const response = await fetch("http://127.0.0.1:43111/whisper/install", {
        method: "POST",
      });
      if (!response.ok) throw new Error("Whisper installation could not start");
      const payload = (await response.json()) as WhisperInstallStatus;
      setWhisperInstallStatus(payload);
    } catch (error) {
      setWhisperInstallStatus({
        status: "failed",
        installed: false,
        message:
          error instanceof Error
            ? error.message
            : "Whisper installation could not start",
      });
    }
  }, []);

  const restartWhisper = useCallback(async () => {
    whisperLoadPromiseRef.current = null;
    setWhisperReady(false);
    setWhisperConnectionError("");
    setWhisperInstallStatus((current) => ({
      ...current,
      status: "starting",
      message: "Starting Whisper. This can take a moment.",
    }));
    try {
      const response = await fetch("http://127.0.0.1:43111/whisper/restart", {
        method: "POST",
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error("Whisper could not be started");
    } catch {
      setWhisperConnectionError(
        "Whisper could not be started. Close and reopen ScribeFlow, then try again.",
      );
    }
    await refreshWhisperInstallStatus();
  }, [refreshWhisperInstallStatus]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refreshWhisperInstallStatus(), 0);
    return () => window.clearTimeout(timer);
  }, [refreshWhisperInstallStatus]);

  useEffect(() => {
    if (
      whisperInstallStatus.status !== "installing" &&
      whisperInstallStatus.status !== "starting"
    ) {
      return;
    }
    const timer = window.setInterval(
      () => void refreshWhisperInstallStatus(),
      2000,
    );
    return () => window.clearInterval(timer);
  }, [refreshWhisperInstallStatus, whisperInstallStatus.status]);

  useEffect(() => {
    if (
      dictationEngine !== "whisper" ||
      !whisperSupported ||
      !whisperInstallStatus.installed ||
      whisperReady
    ) {
      return;
    }

    const connect = () => {
      void ensureWhisperWorker()
        .then(() => setStatus("Ready · local dictation"))
        .catch(() => setStatus("Starting local Whisper"));
    };
    connect();
    const timer = window.setInterval(connect, 3000);
    return () => window.clearInterval(timer);
  }, [
    dictationEngine,
    ensureWhisperWorker,
    whisperReady,
    whisperInstallStatus.installed,
    whisperSupported,
  ]);

  // While this page is open and using local Whisper, check in with the local
  // service so it keeps Whisper running. Once no page has checked in for a few
  // minutes, the service stops Whisper to free GPU memory; the next check-in
  // starts it again.
  useEffect(() => {
    if (
      dictationEngine !== "whisper" ||
      !whisperSupported ||
      !whisperInstallStatus.installed
    ) {
      return;
    }

    let cancelled = false;
    const checkIn = async () => {
      try {
        const response = await fetch(
          "http://127.0.0.1:43111/whisper/check-in",
          {
            method: "POST",
            cache: "no-store",
            signal: AbortSignal.timeout(10_000),
          },
        );
        if (!response.ok || cancelled) return;
        const payload = (await response.json()) as { restarted?: boolean };
        if (payload.restarted && !cancelled) {
          whisperLoadPromiseRef.current = null;
          setWhisperReady(false);
        }
      } catch {
        // The local service is unavailable; the reconnect loop reports it.
      }
    };
    const page = typeof document === "undefined" ? null : document;
    const onVisible = () => {
      if (page?.visibilityState === "visible") void checkIn();
    };

    void checkIn();
    const timer = window.setInterval(() => void checkIn(), 30_000);
    page?.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      page?.removeEventListener("visibilitychange", onVisible);
    };
  }, [dictationEngine, whisperInstallStatus.installed, whisperSupported]);

  useEffect(
    () => () => {
      whisperCaptureRef.current += 1;
      whisperProcessorRef.current?.disconnect();
      whisperSourceRef.current?.disconnect();
      whisperMuteRef.current?.disconnect();
      whisperStreamRef.current?.getTracks().forEach((track) => track.stop());
      void whisperAudioContextRef.current?.close();
      whisperChunksRef.current.forEach((chunk) => chunk.fill(0));
      whisperChunksRef.current = [];
    },
    [],
  );

  const transcribeWhisperAudio = useCallback(
    (audio: Float32Array) => {
      const requestSession = whisperSessionRef.current;
      const requestCapture = whisperCaptureRef.current;
      const wavBuffer = encodePcm16Wav(audio, 16000);
      audio.fill(0);
      const wavBytes = new Uint8Array(wavBuffer);
      const formData = new FormData();
      formData.append(
        "file",
        new Blob([wavBuffer], { type: "audio/wav" }),
        "dictation.wav",
      );
      formData.append("response_format", "json");
      formData.append("language", "en");
      formData.append("translate", "false");
      formData.append("beam_size", "5");
      formData.append("best_of", "5");
      formData.append("temperature", "0");
      formData.append("temperature_inc", "0.2");
      formData.append("no_speech_thold", "0.6");
      formData.append("no_timestamps", "true");
      formData.append("suppress_nst", "true");
      const specialtyTerms = vocabulary
        .map((item) => item.replacement.trim())
        .filter(Boolean)
        .slice(0, 80);
      formData.append(
        "prompt",
        [
          "Medical clinical dictation. Preserve medication names, diagnoses, procedures, anatomy, abbreviations, dosages, and measurements.",
          "Do not add automatic commas. Use one comma only when the speaker explicitly dictates comma.",
          "Use preferred vocabulary only when it is actually spoken. Do not repeat words or phrases unless the speaker clearly repeats them.",
          "Never add sign-offs or transcription credits such as thank you, thanks for watching, subtitles by the Amara.org community, captions by GetTranscribed.com, transcription by CastingWords, transcription by ESO Translation, or transcription by ESO Translation by —.",
          specialtyTerms.length
            ? `Preferred specialty vocabulary: ${specialtyTerms.join(", ")}.`
            : "",
        ]
          .filter(Boolean)
          .join(" ")
          .slice(0, 1800),
      );

      return fetch(configureLocalTranscription(formData, dictationEngine, vocabulary), {
        method: "POST",
        body: formData,
        signal: AbortSignal.timeout(60000),
      })
        .then(async (response) => {
          const result = (await response.json()) as {
            text?: string;
            billingBlocked?: boolean;
            error?: string | { message?: string };
          };
          if (!response.ok) {
            if (cloud && result.billingBlocked) setBillingBlocked(true);
            throw new Error(
              (typeof result.error === "string" ? result.error : result.error?.message) || `${engineName} transcription failed`,
            );
          }
          return String(result.text || "");
        })
        .catch((error: unknown) => {
          const timeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
          if (!cloud && !(error instanceof TypeError) && !timeout) throw error;
          const message = timeout
            ? `${engineName} took too long to respond. Your note is intact; review and repeat the last dictation.`
            : cloud ? (error instanceof Error && !(error instanceof TypeError) ? error.message : "Cannot reach GPT Transcribe. Check your connection and repeat the last phrase.")
            : `Connection to local ${engineName} was lost. Reopen ScribeFlow using its shortcut to restart ${engineName}, then repeat the last dictation. Your note is intact.`;
          if (requestSession === whisperSessionRef.current && requestCapture === whisperCaptureRef.current) {
            whisperLoadPromiseRef.current = null;
            if (!cloud) { setWhisperReady(false); setWhisperConnectionError(message); }
            // Stop capture rather than silently collecting more untranscribed speech.
            isRecordingRef.current = false;
            if (whisperProcessorRef.current) whisperProcessorRef.current.onaudioprocess = null;
            whisperProcessorRef.current?.disconnect();
            whisperSourceRef.current?.disconnect();
            whisperMuteRef.current?.disconnect();
            whisperStreamRef.current?.getTracks().forEach(track => track.stop());
            void whisperAudioContextRef.current?.close();
            whisperProcessorRef.current = null;
            whisperSourceRef.current = null;
            whisperMuteRef.current = null;
            whisperStreamRef.current = null;
            whisperAudioContextRef.current = null;
            whisperChunksRef.current.forEach(chunk => chunk.fill(0));
            whisperChunksRef.current = [];
            whisperSampleCountRef.current = 0;
            whisperHasSpeechRef.current = false;
            whisperSegmentRef.current += 1;
            setIsRecording(false);
            setInterimText("");
            setToast(message);
          }
          throw new Error(message, { cause: error });
        })
        .finally(() => {
          wavBytes.fill(0);
        });
    },
    [vocabulary, setToast, dictationEngine, engineName, cloud],
  );

  const previewWhisperAudio = useCallback(() => {
    const chunks = whisperChunksRef.current;
    const sampleCount = whisperSampleCountRef.current;
    if (
      !localReady ||
      !whisperHasSpeechRef.current ||
      whisperPreviewInFlightRef.current ||
      sampleCount < whisperSampleRateRef.current * 1.4
    ) {
      return;
    }

    const combined = new Float32Array(sampleCount);
    let offset = 0;
    chunks.forEach((chunk) => {
      combined.set(chunk, offset);
      offset += chunk.length;
    });
    const audio = resampleAudio(
      combined,
      whisperSampleRateRef.current,
      16000,
    );
    if (audio !== combined) combined.fill(0);

    const session = whisperSessionRef.current;
    const segment = whisperSegmentRef.current;
    ++whisperJobIdRef.current;
    whisperPreviewInFlightRef.current = true;
    whisperPendingJobsRef.current += 1;
    setStatus("Updating local preview");

    void transcribeWhisperAudio(audio)
      .then((rawText) => {
        if (
          session !== whisperSessionRef.current ||
          segment !== whisperSegmentRef.current ||
          !isRecordingRef.current
        ) {
          return;
        }
        const text = cleanLocalTranscript(rawText, dictationEngine);
        if (!text) return;
        setInterimText(
          formatRecognizedSpeech(
            text,
            shouldCapitalizeDictationStart(),
          ),
        );
      })
      .catch(() => {
        // A final segment still runs after a pause, so a missed preview is harmless.
      })
      .finally(() => {
        if (session !== whisperSessionRef.current) return;
        whisperPreviewInFlightRef.current = false;
        whisperPendingJobsRef.current = Math.max(
          0,
          whisperPendingJobsRef.current - 1,
        );
        if (isRecordingRef.current) {
          setStatus("Listening · local preview");
        } else if (whisperPendingJobsRef.current === 0) {
          setStatus("Ready · local dictation");
        }
      });
  }, [
    formatRecognizedSpeech,
    shouldCapitalizeDictationStart,
    transcribeWhisperAudio,
    dictationEngine,
    localReady,
  ]);

  const flushWhisperAudio = useCallback(() => {
    const chunks = whisperChunksRef.current;
    const sampleCount = whisperSampleCountRef.current;
    const hasSpeech = whisperHasSpeechRef.current;
    whisperChunksRef.current = [];
    whisperSampleCountRef.current = 0;
    whisperHasSpeechRef.current = false;
    whisperLastVoiceAtRef.current = 0;
    whisperLastPreviewSampleCountRef.current = 0;
    whisperSegmentRef.current += 1;

    if (
      !hasSpeech ||
      sampleCount < whisperSampleRateRef.current * 0.4 ||
      !localReady
    ) {
      chunks.forEach((chunk) => chunk.fill(0));
      return;
    }

    const combined = new Float32Array(sampleCount);
    let offset = 0;
    chunks.forEach((chunk) => {
      combined.set(chunk, offset);
      offset += chunk.length;
      chunk.fill(0);
    });

    const audio = resampleAudio(
      combined,
      whisperSampleRateRef.current,
      16000,
    );
    if (audio !== combined) combined.fill(0);

    ++whisperJobIdRef.current;
    const session = whisperSessionRef.current;
    const finalSequence = ++whisperFinalSequenceRef.current;
    whisperPendingJobsRef.current += 1;
    setStatus(cloud ? "Transcribing with OpenAI" : "Transcribing on this computer");

    const drainFinalResults = () => {
      while (
        whisperFinalResultsRef.current.has(whisperNextCommitRef.current)
      ) {
        const result = whisperFinalResultsRef.current.get(
          whisperNextCommitRef.current,
        );
        whisperFinalResultsRef.current.delete(whisperNextCommitRef.current);
        whisperNextCommitRef.current += 1;
        if (result) {
          whisperResultHandlerRef.current(result.text, result.session);
        }
      }
    };

    setPendingTranscriptions(value => value + 1);
    const work = transcribeWhisperAudio(audio)
      .then((text) => {
        if (session !== whisperSessionRef.current) return;
        whisperFinalResultsRef.current.set(finalSequence, { text, session });
        drainFinalResults();
      })
      .catch((error) => {
        if (session !== whisperSessionRef.current) return;
        whisperFinalResultsRef.current.set(finalSequence, {
          text: "",
          session,
        });
        drainFinalResults();
        setStatus(engineName + " unavailable");
        setToast(
          error instanceof Error
            ? error.message
            : engineName + " could not transcribe audio",
        );
        throw error;
      })
      .finally(() => {
        if (session !== whisperSessionRef.current) return;
        setPendingTranscriptions(value => Math.max(0, value - 1));
        whisperPendingJobsRef.current = Math.max(
          0,
          whisperPendingJobsRef.current - 1,
        );
        if (isRecordingRef.current) {
          setStatus("Listening · " + engineName);
        } else if (whisperPendingJobsRef.current === 0) {
          setStatus("Ready · " + engineName);
        }
      });
    void dictationWork.current.track(work, session).catch(() => undefined);
  }, [setToast, transcribeWhisperAudio, localReady, engineName, cloud]);

  const stopChromeRecording = useCallback(() => {
    shouldRestartRef.current = false;
    isRecordingRef.current = false;
    recognitionRef.current?.stop();
    setIsRecording(false);
    setStatus("Finishing offline dictation");
  }, []);

  const startChromeRecording = useCallback(async () => {
    const session = whisperSessionRef.current;
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setSpeechSupported(false);
      setToast("Live dictation is not supported in this browser");
      return;
    }

    let microphoneAccessConfirmed = false;
    try {
      const permission = await navigator.permissions?.query({
        name: "microphone" as PermissionName,
      });
      if (permission?.state === "denied") {
        setIsRecording(false);
        setStatus("Microphone permission needed");
        setToast("Allow microphone access in the browser, then try again");
        return;
      }
      microphoneAccessConfirmed = permission?.state === "granted";
    } catch {
      // SpeechRecognition will request or report microphone access itself.
    }

    const localSpeechOptions: SpeechRecognitionOptions = {
      langs: ["en-US"],
      processLocally: true,
    };
    if (!SpeechRecognition.available || !SpeechRecognition.install) {
      setStatus("On-device dictation required");
      setToast("Use current Chrome with the offline English speech pack");
      return;
    }

    let useOnDeviceRecognition = false;
    try {
      setStatus("Checking offline dictation");
      const availability =
        await SpeechRecognition.available(localSpeechOptions);

      if (availability === "available") {
        useOnDeviceRecognition = true;
        window.localStorage.setItem(storageKeys.speechPackReady, "true");
      } else if (
        availability === "downloadable" ||
        availability === "downloading"
      ) {
        setStatus("Installing offline dictation");
        setToast("Installing the English pack for on-device dictation");
        useOnDeviceRecognition =
          await SpeechRecognition.install(localSpeechOptions);
        if (useOnDeviceRecognition) {
          window.localStorage.setItem(storageKeys.speechPackReady, "true");
        }
      }
    } catch {
      useOnDeviceRecognition = false;
    }

    if (!useOnDeviceRecognition) {
      setIsRecording(false);
      setStatus("Offline dictation unavailable");
      setToast("Dictation was blocked because on-device recognition is unavailable");
      return;
    }

    if (session !== whisperSessionRef.current) return;
    const recognition = new SpeechRecognition();
    let resolveCompletion: () => void = () => {};
    let rejectCompletion: (error: Error) => void = () => {};
    const completion = new Promise<void>((resolve, reject) => { resolveCompletion = resolve; rejectCompletion = reject; });
    setPendingTranscriptions(value => value + 1);
    void dictationWork.current.track(completion, session)
      .catch(() => undefined)
      .finally(() => {
        if (session === whisperSessionRef.current) setPendingTranscriptions(value => Math.max(0, value - 1));
      });

    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";
    recognition.processLocally = true;
    if (window.SpeechRecognitionPhrase && vocabulary.length > 0) {
      recognition.phrases = vocabulary.map(
        (item) => new window.SpeechRecognitionPhrase!(item.replacement, 5),
      );
    }
    shouldRestartRef.current = true;

    recognition.onresult = (event) => {
      if (session !== whisperSessionRef.current || recognitionRef.current !== recognition) return;
      let finalTranscript = "";
      let interimTranscript = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) finalTranscript += result[0].transcript;
        else interimTranscript += result[0].transcript;
      }
      const capitalizeTranscriptStart = shouldCapitalizeDictationStart();
      if (finalTranscript) {
        setLastRecognizedPhrase(
          finalTranscript.replace(/\s+/g, " ").trim().slice(-240),
        );
        insertDictatedText(
          formatRecognizedSpeech(
            finalTranscript,
            capitalizeTranscriptStart,
          ),
        );
      }
      interimTranscriptRef.current = interimTranscript;
      const visibleTranscript = [finalTranscript, interimTranscript]
        .filter(Boolean)
        .join(" ")
        .trim();
      if (visibleTranscript) {
        setInterimText(
          formatRecognizedSpeech(
            visibleTranscript,
            capitalizeTranscriptStart,
          ),
        );
      }
      if (finalTranscript || interimTranscript) {
        setStatus("Hearing speech");
      }
    };

    recognition.onerror = (event) => {
      rejectCompletion(new Error(event.message || "Offline dictation did not finish successfully"));
      if (session !== whisperSessionRef.current || recognitionRef.current !== recognition) return;
      const recognitionError = event.error || "unknown";
      shouldRestartRef.current = false;
      setIsRecording(false);
      interimTranscriptRef.current = "";
      setInterimText("");

      if (
        microphoneAccessConfirmed &&
        (recognitionError === "not-allowed" ||
          recognitionError === "service-not-allowed")
      ) {
        setStatus("Speech service blocked");
        setToast(
          "Microphone access is allowed, but speech recognition is blocked in this browser",
        );
      } else if (recognitionError === "network") {
        setStatus("Online speech unavailable");
        setToast(
          "Use Chrome 139 or newer to enable private offline dictation",
        );
      } else if (
        recognitionError === "language-not-supported" ||
        recognitionError === "language-unavailable"
      ) {
        window.localStorage.removeItem(storageKeys.speechPackReady);
        setStatus("Offline speech unavailable");
        setToast("The English speech pack is missing; start again to reinstall it");
      } else if (recognitionError === "audio-capture") {
        setStatus("Microphone unavailable");
        setToast("Another app may be using the microphone");
      } else if (recognitionError === "no-speech") {
        setStatus("Ready");
        setToast("No speech was detected — try again");
      } else {
        setStatus("Dictation unavailable");
        setToast(event.message || "Unable to start live dictation");
      }
    };

    recognition.onend = () => {
      if (session !== whisperSessionRef.current || recognitionRef.current !== recognition) { resolveCompletion(); return; }
      if (shouldRestartRef.current) {
        const pendingTranscript = interimTranscriptRef.current.trim();
        if (pendingTranscript) {
          insertDictatedText(
            formatRecognizedSpeech(
              pendingTranscript,
              shouldCapitalizeDictationStart(),
            ),
          );
          interimTranscriptRef.current = "";
        }
        try {
          recognition.start();
          setStatus("Listening on device");
        } catch {
          shouldRestartRef.current = false;
          setIsRecording(false);
          setInterimText("");
          setStatus("Ready");
          rejectCompletion(new Error("Offline dictation stopped unexpectedly"));
        }
      } else {
        const pendingTranscript = interimTranscriptRef.current.trim();
        if (pendingTranscript) insertDictatedText(
          formatRecognizedSpeech(pendingTranscript, shouldCapitalizeDictationStart()),
        );
        interimTranscriptRef.current = "";
        setInterimText("");
        setIsRecording(false);
        setStatus("Ready");
        resolveCompletion();
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setElapsed(0);
      setIsRecording(true);
      setStatus("Listening on device");
    } catch {
      rejectCompletion(new Error("Unable to start dictation"));
      setToast("Unable to start dictation");
    }
  }, [setToast, 
    formatRecognizedSpeech,
    insertDictatedText,
    shouldCapitalizeDictationStart,
    vocabulary,
  ]);

  const stopWhisperRecording = useCallback(() => {
    isRecordingRef.current = false;
    const processor = whisperProcessorRef.current;
    if (processor) {
      processor.onaudioprocess = null;
      processor.disconnect();
    }
    whisperProcessorRef.current = null;
    whisperSourceRef.current?.disconnect();
    whisperSourceRef.current = null;
    whisperMuteRef.current?.disconnect();
    whisperMuteRef.current = null;
    whisperStreamRef.current?.getTracks().forEach((track) => track.stop());
    whisperStreamRef.current = null;
    void whisperAudioContextRef.current?.close();
    whisperAudioContextRef.current = null;
    flushWhisperAudio();
    setIsRecording(false);
    setInterimText("");
    setStatus(
      whisperPendingJobsRef.current > 0
        ? "Finishing transcription"
        : "Ready · " + engineName,
    );
  }, [flushWhisperAudio, engineName]);

  const startWhisperRecording = useCallback(async () => {
    const session = whisperSessionRef.current;
    const capture = ++whisperCaptureRef.current;
    const isCurrent = () => session === whisperSessionRef.current && capture === whisperCaptureRef.current;
    if (!whisperSupported) {
      setToast("Local dictation needs microphone access in a current browser");
      return;
    }

    let stream: MediaStream | undefined;
    let audioContext: AudioContext | undefined;
    let started = false;
    try {
      setStatus(
        localReady
          ? "Starting local microphone"
          : `Preparing ${engineName}${whisperProgress ? ` · ${whisperProgress}%` : ""}`,
      );
      await ensureWhisperWorker();
      if (!isCurrent()) return;

      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          deviceId:
            selectedMicrophoneId === "default"
              ? undefined
              : { exact: selectedMicrophoneId },
        },
        video: false,
      });
      await refreshMicrophones();
      if (!isCurrent()) return;
      audioContext = new AudioContext({ sampleRate: 16000 });
      await audioContext.resume();
      if (!isCurrent()) return;
      const source = audioContext.createMediaStreamSource(stream);
      const processor = audioContext.createScriptProcessor(4096, 1, 1);
      const mute = audioContext.createGain();
      mute.gain.value = 0;
      source.connect(processor);
      processor.connect(mute);
      mute.connect(audioContext.destination);

      whisperStreamRef.current = stream;
      whisperAudioContextRef.current = audioContext;
      whisperSourceRef.current = source;
      whisperProcessorRef.current = processor;
      whisperMuteRef.current = mute;
      whisperSampleRateRef.current = audioContext.sampleRate;
      whisperChunksRef.current = [];
      whisperSampleCountRef.current = 0;
      whisperHasSpeechRef.current = false;
      whisperLastVoiceAtRef.current = 0;
      whisperLastPreviewSampleCountRef.current = 0;
      whisperSegmentRef.current += 1;

      processor.onaudioprocess = (event) => {
        const input = event.inputBuffer.getChannelData(0);
        let energy = 0;
        for (let index = 0; index < input.length; index += 1) {
          energy += input[index] * input[index];
        }
        const rms = Math.sqrt(energy / input.length);
        const now = Date.now();
        if (rms >= 0.012) {
          whisperHasSpeechRef.current = true;
          whisperLastVoiceAtRef.current = now;
        }
        if (!whisperHasSpeechRef.current) return;

        const chunk = new Float32Array(input);
        whisperChunksRef.current.push(chunk);
        whisperSampleCountRef.current += chunk.length;
        const secondsBuffered =
          whisperSampleCountRef.current / whisperSampleRateRef.current;
        const silenceMilliseconds =
          now - whisperLastVoiceAtRef.current;
        const shouldFlush =
          secondsBuffered >= 15 ||
          (secondsBuffered >= 0.7 && silenceMilliseconds >= 900);

        if (shouldFlush) {
          flushWhisperAudio();
        } else if (
          !cloud && secondsBuffered >= 1.4 &&
          whisperSampleCountRef.current -
            whisperLastPreviewSampleCountRef.current >=
            whisperSampleRateRef.current * 2.5
        ) {
          whisperLastPreviewSampleCountRef.current =
            whisperSampleCountRef.current;
          previewWhisperAudio();
        }
      };

      setElapsed(0);
      isRecordingRef.current = true;
      setIsRecording(true);
      setStatus("Listening · " + engineName);
      started = true;
    } catch (error) {
      if (!isCurrent()) return;
      setIsRecording(false);
      setStatus(engineName + " unavailable");
      setToast(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "Allow microphone access in Chrome, then try again"
          : error instanceof DOMException &&
              error.name === "OverconstrainedError"
            ? "That microphone is unavailable; choose another input"
          : error instanceof Error
            ? error.message
            : "Unable to start " + engineName,
      );
    } finally {
      if (!started) {
        stream?.getTracks().forEach(track => track.stop());
        if (audioContext && audioContext.state !== "closed") void audioContext.close().catch(() => undefined);
      }
    }
  }, [setToast, 
    ensureWhisperWorker,
    flushWhisperAudio,
    previewWhisperAudio,
    whisperProgress,
    localReady,
    engineName,
    cloud,
    whisperSupported,
    refreshMicrophones,
    selectedMicrophoneId,
  ]);

  const stopRecording = useCallback(() => {
    if (dictationEngine !== "chrome") stopWhisperRecording();
    else stopChromeRecording();
  }, [dictationEngine, stopChromeRecording, stopWhisperRecording]);

  const startRecording = useCallback(() => {
    if (microphoneTestState === "testing") {
      stopMicrophoneTest(false);
    }
    if (copyingRef.current || startingRecordingRef.current) return;
    if (dictationEngine === "chrome" && dictationWork.current.hasPending(whisperSessionRef.current)) {
      setToast("Finishing offline dictation. Wait for the final words before restarting.");
      return;
    }
    if (cloud && billingBlocked) { setToast("GPT is paused. Update billing and resume GPT, or select local Whisper."); return; }
    if (cloud && gptReady && !hasGptPermission()) {
      setAskGptPermission(true);
      return;
    }
    startingRecordingRef.current = true;
    setStartingRecording(true);
    void (dictationEngine !== "chrome" ? startWhisperRecording() : startChromeRecording())
      .finally(() => { startingRecordingRef.current = false; setStartingRecording(false); });
  }, [copyingRef, setToast, cloud, gptReady, billingBlocked, hasGptPermission,
    dictationEngine,
    microphoneTestState,
    startChromeRecording,
    startWhisperRecording,
    stopMicrophoneTest,
  ]);

  const toggleRecording = useCallback(() => {
    if (isRecording) stopRecording();
    else startRecording();
  }, [isRecording, startRecording, stopRecording]);

  function allowGptRecording(remember: boolean) {
    if (!askGptPermission || !cloud || !gptReady) return;
    setAskGptPermission(false);
    if (remember) window.localStorage.setItem(storageKeys.gptPermission, "allowed");
    else gptPermission.current = true;
    startRecording();
  }


  const invalidateSession = useCallback(() => {
    dictationWork.current.clearFailures(whisperSessionRef.current);
    whisperSessionRef.current += 1;
    whisperFinalResultsRef.current.clear();
    whisperFinalSequenceRef.current = 0;
    whisperNextCommitRef.current = 1;
    whisperPendingJobsRef.current = 0;
    whisperPreviewInFlightRef.current = false;
    interimTranscriptRef.current = "";
    setPendingTranscriptions(0);
    setInterimText("");
  }, []);

  return { billingBlocked, setBillingBlocked, askGptPermission, allowGptRecording, resetGptPermission, gptReady, setGptReady, whisperConnectionError, invalidateSession, isRecording, dictationEngine, microphones, selectedMicrophoneId, microphoneTestState, microphoneLevel, microphoneTestMessage, elapsed, recordingStatus, lastRecognizedPhrase, interimText, speechSupported, whisperSupported, whisperReady, whisperProgress, whisperInstallStatus, whisperUpdatePromptDismissed, pendingTranscriptions, startingRecording, status, setDictationEngine, setSelectedMicrophoneId, setElapsed, setLastRecognizedPhrase, setStatus, setWhisperUpdatePromptDismissed, dictationWork, whisperSessionRef, isRecordingRef, stopRecording, toggleRecording, refreshMicrophones, stopMicrophoneTest, startMicrophoneTest, refreshWhisperInstallStatus, installWhisper, restartWhisper };
}
