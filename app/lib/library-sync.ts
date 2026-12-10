import type { VaultWriteResponse } from "./types";

type LibraryPayload = { updatedAt: number };
type PendingSave<T> = { base: T | null; payload: T };

export type LibraryConfig<T extends LibraryPayload> = {
  name: string;
  starter: () => T;
  parse: (value: string | null) => T | null;
  readCache: (storage: Storage) => T | null;
  writeCache: (storage: Storage, payload: T) => void;
  migrate?: (remote: T, local: T) => T;
};

export class LibrarySync<T extends LibraryPayload> {
  private confirmed: T | null = null;
  private current: T | null = null;
  private pending: PendingSave<T> | null = null;
  private sending: Promise<boolean> | null = null;
  private revision = 0;
  private disposed = false;
  private readonly key: string;
  private readonly url: string;

  constructor(private config: LibraryConfig<T>, private storage: Storage,
    private display: (payload: T) => void, private status: (message: string) => void,
    private conflict: (message: string) => void) {
    this.key = `scribe-pending-${config.name}-v1`;
    this.url = `http://127.0.0.1:43111/config/${config.name}`;
  }

  dispose() { this.disposed = true; }

  private publish(value: T) {
    this.current = value;
    this.config.writeCache(this.storage, value);
    this.display(value);
  }

  private async readRemote() {
    const response = await fetch(this.url, { cache: "no-store" });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Could not read shared library");
    const payload = this.config.parse(await response.text());
    if (!payload) throw new Error("Invalid shared library");
    return payload;
  }

  async start() {
    const raw = this.storage.getItem(this.key);
    if (raw) {
      try {
        const stored = JSON.parse(raw);
        const payload = this.config.parse(JSON.stringify(stored.payload));
        const base = this.config.parse(JSON.stringify(stored.base));
        if (payload && (base || stored.base === null)) this.pending = { payload, base };
      } catch { /* The regular browser backup can still be restored. */ }
    }
    if (this.pending) {
      this.confirmed = this.pending.base;
      this.publish(this.pending.payload);
      await this.flush();
      return;
    }
    const local = this.config.readCache(this.storage);
    let remote: T | null;
    try {
      remote = await this.readRemote();
    } catch {
      if (!this.disposed) {
        this.confirmed = local;
        // A first launch without the server must not date an untouched starter
        // library as a new edit and replace an existing shared library on restart.
        this.current = local || this.config.starter();
        this.display(this.current);
        this.status("Browser backup only");
      }
      return;
    }
    if (this.disposed) return;
    this.confirmed = remote;
    if (local && remote && local.updatedAt === 0 && this.config.migrate) {
      await this.save(this.config.migrate(remote, local));
    } else if (!remote || (local && local.updatedAt > remote.updatedAt)) {
      await this.save(local || this.config.starter());
    } else {
      this.publish(remote);
      this.status("Saved in OneDrive folder");
    }
  }

  async refresh() {
    if (this.pending) return this.flush();
    if (!this.current || this.disposed) return false;
    const revision = this.revision;
    const remote = await this.readRemote();
    if (this.disposed || revision !== this.revision || this.pending) return true;
    if (!remote) {
      this.confirmed = null;
      return this.save(this.current);
    }
    if (this.current.updatedAt === 0 && this.config.migrate) {
      this.confirmed = remote;
      return this.save(this.config.migrate(remote, this.current));
    }
    if (!this.confirmed || remote.updatedAt > this.confirmed.updatedAt) {
      this.confirmed = remote;
      this.publish(remote);
      this.status("Saved in OneDrive folder");
    } else if (remote.updatedAt === this.confirmed.updatedAt) {
      this.status("Saved in OneDrive folder");
    }
    return true;
  }

  save(payload: T): Promise<boolean> {
    this.revision++;
    // Keep the last acknowledged base for a three-way merge, even after relaunch.
    this.pending = { base: this.pending ? this.pending.base : this.confirmed, payload };
    this.storage.setItem(this.key, JSON.stringify(this.pending));
    this.publish(payload);
    this.status("Syncing to Documents...");
    return this.flush();
  }

  private flush(): Promise<boolean> {
    if (!this.sending) {
      this.sending = this.sendPending().finally(() => { this.sending = null; });
    }
    return this.sending;
  }

  private async sendPending(): Promise<boolean> {
    try {
      while (this.pending && !this.disposed) {
        const sent: PendingSave<T> = this.pending;
        const response = await fetch(this.url, {
          method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sent),
        });
        if (!response.ok) throw new Error("Shared save failed");
        const result: VaultWriteResponse<T> = await response.json();
        const acknowledged = this.config.parse(JSON.stringify(result.payload));
        if (!acknowledged) throw new Error("Invalid shared save response");
        if (this.disposed) return false;
        this.confirmed = acknowledged;
        if (result.conflictCount) this.conflict(result.message);
        if (this.pending === sent) {
          this.publish(acknowledged);
          this.pending = null;
          this.storage.removeItem(this.key);
          this.status(result.conflictCount ? "Merged safely; conflicts preserved" : "Saved in OneDrive folder");
        } else {
          // The next draft was made against the submitted snapshot, before the merge returned.
          this.pending = { base: sent.payload, payload: this.pending.payload };
          this.storage.setItem(this.key, JSON.stringify(this.pending));
        }
      }
      return true;
    } catch {
      if (!this.disposed) this.status("Browser backup only");
      return false;
    }
  }
}
