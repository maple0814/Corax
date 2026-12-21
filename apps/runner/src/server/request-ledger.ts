export type RequestLedgerErrorCode =
  "request_id_conflict" | "request_ledger_full";

export class RequestLedgerError extends Error {
  constructor(readonly code: RequestLedgerErrorCode) {
    super(
      code === "request_id_conflict"
        ? "Request ID is already bound to a different command"
        : "Command request ledger is full; retry after earlier entries expire",
    );
    this.name = "RequestLedgerError";
  }
}

type Entry<T> = {
  fingerprint: string;
  expiresAt?: number;
  promise: Promise<T>;
};

export type RequestLease<T> = {
  promise: Promise<T>;
  replayed: boolean;
};

export class RequestLedger<T> {
  private readonly entries = new Map<string, Entry<T>>();

  constructor(
    private readonly options: {
      capacity: number;
      ttlMs: number;
      now?: () => number;
    },
  ) {
    if (!Number.isSafeInteger(options.capacity) || options.capacity < 1)
      throw new Error("request ledger capacity must be a positive integer");
    if (!Number.isSafeInteger(options.ttlMs) || options.ttlMs < 1)
      throw new Error("request ledger TTL must be a positive integer");
  }

  get size(): number {
    return this.entries.size;
  }

  acquire(
    requestId: string,
    fingerprint: string,
    execute: () => Promise<T>,
  ): RequestLease<T> {
    this.pruneExpired();
    const existing = this.entries.get(requestId);
    if (existing) {
      if (existing.fingerprint !== fingerprint)
        throw new RequestLedgerError("request_id_conflict");
      return { promise: existing.promise, replayed: true };
    }
    if (this.entries.size >= this.options.capacity)
      throw new RequestLedgerError("request_ledger_full");

    const entry: Entry<T> = {
      fingerprint,
      promise: Promise.resolve().then(execute),
    };
    entry.promise = entry.promise.then(
      (result) => {
        entry.expiresAt = this.now() + this.options.ttlMs;
        return result;
      },
      (error: unknown) => {
        entry.expiresAt = this.now() + this.options.ttlMs;
        throw error;
      },
    );
    this.entries.set(requestId, entry);
    return { promise: entry.promise, replayed: false };
  }

  private pruneExpired(): void {
    const now = this.now();
    for (const [requestId, entry] of this.entries) {
      if (entry.expiresAt !== undefined && entry.expiresAt <= now)
        this.entries.delete(requestId);
    }
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }
}
