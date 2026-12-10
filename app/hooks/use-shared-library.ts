"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Template, TemplateVaultPayload, Quicktext, VocabularyItem, WritingToolsVaultPayload, SharedStorageStatus } from "../lib/types";
import { starterTemplates, starterQuicktexts, storageKeys, legacyPatientDataStorageKeys, parseStoredTemplates, parseTemplateVaultPayload, parseStoredQuicktexts, parseStoredVocabulary, parseWritingToolsVaultPayload, mergeWritingToolsForMigration } from "../lib/library";
import { LibrarySync, type LibraryConfig } from "../lib/library-sync";

const templateConfig: LibraryConfig<TemplateVaultPayload> = {
  name: "templates",
  parse: parseTemplateVaultPayload,
  starter: () => ({ version: 1, updatedAt: Date.now(), templates: starterTemplates }),
  readCache(storage) {
    const templates = parseStoredTemplates(storage.getItem(storageKeys.templates)) ??
      parseStoredTemplates(storage.getItem(storageKeys.templatesBackup));
    return templates && { version: 1, templates, updatedAt: Number(storage.getItem(storageKeys.templatesUpdatedAt)) || Date.now() };
  },
  writeCache(storage, value) {
    const serialized = JSON.stringify(value.templates);
    storage.setItem(storageKeys.templates, serialized);
    storage.setItem(storageKeys.templatesBackup, serialized);
    storage.setItem(storageKeys.templatesUpdatedAt, String(value.updatedAt));
  },
};

const writingConfig: LibraryConfig<WritingToolsVaultPayload> = {
  name: "writing-tools",
  parse: parseWritingToolsVaultPayload,
  starter: () => ({ version: 1, updatedAt: Date.now(), quicktexts: starterQuicktexts, vocabulary: [] }),
  readCache(storage) {
    const quicktexts = parseStoredQuicktexts(storage.getItem(storageKeys.quicktexts));
    const vocabulary = parseStoredVocabulary(storage.getItem(storageKeys.vocabulary));
    if (!quicktexts && !vocabulary) return null;
    return { version: 1, updatedAt: Number(storage.getItem(storageKeys.writingToolsUpdatedAt)) || 0,
      quicktexts: quicktexts ?? starterQuicktexts, vocabulary: vocabulary ?? [] };
  },
  writeCache(storage, value) {
    storage.setItem(storageKeys.quicktexts, JSON.stringify(value.quicktexts));
    storage.setItem(storageKeys.vocabulary, JSON.stringify(value.vocabulary));
    storage.setItem(storageKeys.writingToolsUpdatedAt, String(value.updatedAt));
  },
  migrate: mergeWritingToolsForMigration,
};

export function useSharedLibrary(setToast: (message: string) => void) {
  const [quicktexts, setQuicktexts] = useState(starterQuicktexts);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templatesReady, setTemplatesReady] = useState(false);
  const [templateStorageStatus, setTemplateStorageStatus] = useState("Loading protected copy");
  const [vocabulary, setVocabulary] = useState<VocabularyItem[]>([]);
  const [writingToolsReady, setWritingToolsReady] = useState(false);
  const [writingToolsStorageStatus, setWritingToolsStorageStatus] = useState("Loading shared copy");
  const [sharedStorageStatus, setSharedStorageStatus] = useState<SharedStorageStatus | null>(null);
  const [syncRefreshing, setSyncRefreshing] = useState(false);
  const [syncConflictNotice, setSyncConflictNotice] = useState("");
  const templateSync = useRef<LibrarySync<TemplateVaultPayload> | null>(null);
  const writingSync = useRef<LibrarySync<WritingToolsVaultPayload> | null>(null);
  const refreshSharedLibraryRef = useRef<((showFeedback?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    const storage = window.localStorage;
    legacyPatientDataStorageKeys.forEach(key => storage.removeItem(key));
    const templates = new LibrarySync(templateConfig, storage, value => {
      setTemplates(value.templates);
      setTemplatesReady(true);
    }, setTemplateStorageStatus, setSyncConflictNotice);
    const writing = new LibrarySync(writingConfig, storage, value => {
      setQuicktexts(value.quicktexts);
      setVocabulary(value.vocabulary);
      setWritingToolsReady(true);
    }, setWritingToolsStorageStatus, setSyncConflictNotice);
    templateSync.current = templates;
    writingSync.current = writing;
    let cancelled = false;
    let initialized = false;
    async function refreshStatus() {
      const response = await fetch("http://127.0.0.1:43111/config/status", { cache: "no-store" });
      if (!response.ok) return false;
      const status = await response.json() as SharedStorageStatus;
      if (!cancelled) setSharedStorageStatus(status);
      return true;
    }
    async function refresh(showFeedback = false) {
      if (!initialized || cancelled) return;
      if (showFeedback) setSyncRefreshing(true);
      const checks = await Promise.allSettled([templates.refresh(), writing.refresh(), refreshStatus()]);
      if (showFeedback && !cancelled) {
        const success = checks.every(result => result.status === "fulfilled" && result.value);
        setToast(success ? "Shared libraries checked" : "Shared libraries could not be checked; browser backups remain");
        setSyncRefreshing(false);
      }
    }
    void Promise.allSettled([templates.start(), writing.start(), refreshStatus()]).then(() => { initialized = true; });
    refreshSharedLibraryRef.current = refresh;
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(refresh, 5000);
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      cancelled = true;
      templates.dispose();
      writing.dispose();
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      refreshSharedLibraryRef.current = null;
    };
  }, [setToast]);

  const saveWritingTools = useCallback((quicktexts: Quicktext[], vocabulary: VocabularyItem[]) => {
    void writingSync.current?.save({ version: 1, updatedAt: Date.now(), quicktexts, vocabulary });
  }, []);

  const saveTemplates = useCallback((templates: Template[]) => {
    void templateSync.current?.save({ version: 1, updatedAt: Date.now(), templates });
  }, []);

  return { quicktexts, templates, templatesReady, templateStorageStatus, vocabulary, writingToolsReady, writingToolsStorageStatus, sharedStorageStatus, syncRefreshing, syncConflictNotice, refreshSharedLibraryRef, saveWritingTools, saveTemplates };
}
