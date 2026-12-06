// ============================================================
// ファイルの読み書き（spec.md §2・§10）。ブラウザ専用。
// - 開く: File System Access API（showOpenFilePicker）が使えればそれで開き、上書き保存のためにハンドルを持つ。
//   使えなければ <input type="file">。URL に ?fsapi=0 を付けると常に <input> を使う（自動の確認作業用）
// - 保存: ハンドルがあれば上書き。なければ showSaveFilePicker、それも無ければダウンロード
// - 画像: <input type="file"> で選び、データ URL にして元の大きさを取る（固定画像。spec.md §9）
// ============================================================

/** File System Access API のファイルハンドル（型定義が無い環境向けの最小限の形） */
export interface FileHandleLike {
    name: string;
    getFile(): Promise<File>;
    createWritable?: () => Promise<{ write(data: string | Blob): Promise<void>; close(): Promise<void> }>;
}

/** 開いたテキストファイル */
export interface OpenedTextFile {
    name: string;
    text: string;
    /** 上書き保存に使うハンドル（<input> で開いたときは null） */
    handle: FileHandleLike | null;
}

/** ファイルの種類の指定 */
export interface FileKind {
    description: string;
    mime: string;
    extensions: string[];
}

export const SVG_FILE: FileKind = { description: "SVG ファイル", mime: "image/svg+xml", extensions: [".svg"] };
export const JSON_FILE: FileKind = { description: "JSON ファイル", mime: "application/json", extensions: [".json"] };
export const IMAGE_FILE: FileKind = {
    description: "画像ファイル",
    mime: "image/*",
    extensions: [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"],
};

type PickerWindow = Window & {
    showOpenFilePicker?: (opts: unknown) => Promise<FileHandleLike[]>;
    showSaveFilePicker?: (opts: unknown) => Promise<FileHandleLike>;
};

/** File System Access API を使うか */
function fsApiEnabled(): boolean {
    if (typeof window === "undefined") return false;
    if (new URLSearchParams(window.location.search).get("fsapi") === "0") return false;
    return typeof (window as PickerWindow).showOpenFilePicker === "function";
}

/** 利用者が選択を取り消したときの例外か */
function isAbort(e: unknown): boolean {
    return e instanceof DOMException && e.name === "AbortError";
}

/** <input type="file"> でファイルを1つ選ぶ（取り消しは null） */
export function pickFileWithInput(kind: FileKind): Promise<File | null> {
    return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = [kind.mime, ...kind.extensions].join(",");
        input.style.display = "none";
        // 自動の確認作業（ヘッドレスブラウザ）から見つけられるように目印を付ける
        input.setAttribute("data-testid", "file-input");
        let settled = false;
        const finish = (f: File | null) => {
            if (settled) return;
            settled = true;
            input.remove();
            resolve(f);
        };
        input.addEventListener("change", () => finish(input.files?.[0] ?? null));
        input.addEventListener("cancel", () => finish(null));
        document.body.appendChild(input);
        input.click();
    });
}

/** テキストファイルを1つ開く（取り消しは null） */
export async function openTextFile(kind: FileKind): Promise<OpenedTextFile | null> {
    if (fsApiEnabled()) {
        try {
            const [handle] = await (window as PickerWindow).showOpenFilePicker!({
                types: [{ description: kind.description, accept: { [kind.mime]: kind.extensions } }],
                multiple: false,
            });
            const file = await handle.getFile();
            return { name: file.name, text: await file.text(), handle };
        } catch (e) {
            if (isAbort(e)) return null;
            throw e;
        }
    }
    const file = await pickFileWithInput(kind);
    if (!file) return null;
    return { name: file.name, text: await file.text(), handle: null };
}

/** 保存の結果 */
export interface SaveResult {
    name: string;
    handle: FileHandleLike | null;
    /** ダウンロードで保存した（上書きではない） */
    downloaded: boolean;
}

/**
 * テキストを保存する。
 * @param handle 上書きするファイル（saveAs が false のとき使う）
 * @param saveAs 名前を付けて保存
 * @returns 取り消したら null
 */
export async function saveTextFile(
    text: string,
    opts: { suggestedName: string; kind: FileKind; handle?: FileHandleLike | null; saveAs?: boolean },
): Promise<SaveResult | null> {
    // 上書き保存
    if (!opts.saveAs && opts.handle?.createWritable) {
        const w = await opts.handle.createWritable();
        await w.write(text);
        await w.close();
        return { name: opts.handle.name, handle: opts.handle, downloaded: false };
    }
    const win = typeof window !== "undefined" ? (window as PickerWindow) : null;
    if (fsApiEnabled() && win?.showSaveFilePicker) {
        try {
            const handle = await win.showSaveFilePicker({
                suggestedName: opts.suggestedName,
                types: [{ description: opts.kind.description, accept: { [opts.kind.mime]: opts.kind.extensions } }],
            });
            if (handle.createWritable) {
                const w = await handle.createWritable();
                await w.write(text);
                await w.close();
            }
            return { name: handle.name, handle, downloaded: false };
        } catch (e) {
            if (isAbort(e)) return null;
            throw e;
        }
    }
    downloadText(text, opts.suggestedName, opts.kind.mime);
    return { name: opts.suggestedName, handle: null, downloaded: true };
}

/** テキストをダウンロードさせる */
export function downloadText(text: string, fileName: string, mime: string): void {
    const blob = new Blob([text], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** ファイルをデータ URL にする */
export function readFileAsDataUrl(file: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(r.error);
        r.readAsDataURL(file);
    });
}

/** データ URL の画像の元の大きさ（ピクセル） */
export function loadImageSize(dataUrl: string): Promise<{ width: number; height: number }> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth || 100, height: img.naturalHeight || 100 });
        img.onerror = () => reject(new Error("画像を読み込めません"));
        img.src = dataUrl;
    });
}

/** 選んだ画像（データ URL と元の大きさ） */
export interface PickedImage {
    name: string;
    dataUrl: string;
    width: number;
    height: number;
}

/** 画像ファイルを選び、データ URL と元の大きさを返す（取り消しは null） */
export async function pickImage(): Promise<PickedImage | null> {
    const file = await pickFileWithInput(IMAGE_FILE);
    if (!file) return null;
    const dataUrl = await readFileAsDataUrl(file);
    const size = await loadImageSize(dataUrl);
    return { name: file.name, dataUrl, ...size };
}

/** JSON のテキストを読む（オブジェクトでなければエラー） */
export function parseJsonObject(text: string): { ok: true; value: Record<string, unknown> } | { ok: false; message: string } {
    try {
        const v: unknown = JSON.parse(text);
        if (typeof v !== "object" || v === null || Array.isArray(v)) return { ok: false, message: "JSON のオブジェクトではありません" };
        return { ok: true, value: v as Record<string, unknown> };
    } catch (e) {
        return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
}

/** ファイル名からヘッダー用かボディ用かを推測する（名前に header を含めばヘッダー） */
export function guessTemplateRole(fileName: string): "header" | "body" {
    return /header/i.test(fileName) ? "header" : "body";
}
