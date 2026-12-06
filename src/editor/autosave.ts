// ============================================================
// 編集中の内容の自動の一時保存と復元（spec.md §10「再読み込みしても続きから作業できる」）。
// 大きな埋め込み画像を考えて IndexedDB に保存する（localStorage は数 MB で上限になるため）。
// 保存するのは serialize() の文字列と、ファイル名・変数リスト・アイコン辞書・重ねるSVG。履歴と ID は復元されない（02b §10）。
// 保存先は AutosaveBackend として差し替えられる（単体試験ではメモリ上のものを使う）。
// ============================================================

/** 読み込んだ JSON（変数リスト・アイコン辞書） */
export interface SavedJson {
    name: string;
    value: Record<string, unknown>;
}

/** 一時保存の中身 */
export interface AutosaveRecord {
    /** 形式の版（中身を変えたら上げる） */
    format: 1;
    /** 文書の SVG 文字列 */
    text: string;
    fileName: string;
    templateRole: "header" | "body";
    /** 保存（ファイルへの書き出し）していない変更があったか */
    dirty: boolean;
    /** 一時保存した時刻（ミリ秒） */
    savedAt: number;
    drawParams?: SavedJson | null;
    iconList?: SavedJson | null;
    overlay?: { name: string; text: string } | null;
}

/** 一時保存の保存先 */
export interface AutosaveBackend {
    load(): Promise<AutosaveRecord | null>;
    save(record: AutosaveRecord): Promise<void>;
    clear(): Promise<void>;
}

/** 読み込んだ値が一時保存の形か（壊れた・古い形式なら復元しない） */
export function isAutosaveRecord(v: unknown): v is AutosaveRecord {
    if (typeof v !== "object" || v === null) return false;
    const r = v as Partial<AutosaveRecord>;
    return r.format === 1 && typeof r.text === "string" && typeof r.fileName === "string" && typeof r.savedAt === "number";
}

/** メモリ上の保存先（単体試験・IndexedDB が使えないとき） */
export function createMemoryBackend(): AutosaveBackend & { record: AutosaveRecord | null } {
    const b = {
        record: null as AutosaveRecord | null,
        async load() {
            return b.record;
        },
        async save(r: AutosaveRecord) {
            b.record = r;
        },
        async clear() {
            b.record = null;
        },
    };
    return b;
}

const DB_NAME = "svgTempleteEditor";
const STORE = "autosave";
const KEY = "current";

/** IndexedDB を開く */
function openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

/** 1回の読み書き */
async function withStore<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await openDb();
    try {
        return await new Promise<T>((resolve, reject) => {
            const tx = db.transaction(STORE, mode);
            const req = fn(tx.objectStore(STORE));
            tx.oncomplete = () => resolve(req.result);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });
    } finally {
        db.close();
    }
}

/** IndexedDB の保存先（使えない環境ではメモリ上のものを返す） */
export function createIndexedDbBackend(): AutosaveBackend {
    if (typeof indexedDB === "undefined") return createMemoryBackend();
    return {
        async load() {
            const v = await withStore("readonly", (s) => s.get(KEY));
            return isAutosaveRecord(v) ? v : null;
        },
        async save(record) {
            await withStore("readwrite", (s) => s.put(record, KEY));
        },
        async clear() {
            await withStore("readwrite", (s) => s.delete(KEY));
        },
    };
}

/**
 * 変更のたびに呼ぶと、最後の呼び出しから delayMs 待ってから保存する（連続した入力でまとめる）。
 * flush() で待たずに保存する（ページを離れる前など）。
 */
export function createDebouncedSaver(backend: AutosaveBackend, delayMs: number, onError?: (e: unknown) => void) {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pending: (() => AutosaveRecord) | null = null;
    const run = async () => {
        timer = null;
        const make = pending;
        pending = null;
        if (!make) return;
        try {
            await backend.save(make());
        } catch (e) {
            onError?.(e);
        }
    };
    return {
        /** 保存を予約する（中身は保存する時点で作る） */
        schedule(make: () => AutosaveRecord) {
            pending = make;
            if (timer) clearTimeout(timer);
            timer = setTimeout(run, delayMs);
        },
        /** 予約中の保存をすぐ行う */
        async flush() {
            if (timer) clearTimeout(timer);
            await run();
        },
        /** 予約を取り消す */
        cancel() {
            if (timer) clearTimeout(timer);
            timer = null;
            pending = null;
        },
    };
}
