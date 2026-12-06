// ============================================================
// エディタの画面の状態（段階2c）。React の useSyncExternalStore で購読できる外部ストア。
// - 開いている文書（SvgDocument）と、その変更の番号（doc.subscribe で受け取る）
// - 選択（複数可）・ツリーの開閉・表示/非表示とロック（エディタ上だけ。SVG には保存しない。spec.md §6.1）
// - キャンバスの表示方式とタブ、変数リスト・アイコン辞書・重ねるSVG、言語・デバッグ枠
// - 確認の結果（issues）と入力欄の補助（fieldAssist）の受け口（次の段階で繋ぐ）
// - 自動の一時保存（autosave.ts）
// 文書の DOM は直接書き換えず、必ず doc の操作を通す（02b §10）。
// ============================================================
import { addFuncDef, deleteFuncDef, findFuncDef, renameFuncDef, SvgDocument, type ChangeEvent, type Result } from "@/src/model";
import { getPlacement, type KindId } from "@/src/schema";
import { createDebouncedSaver, type AutosaveBackend, type AutosaveRecord, type SavedJson } from "./autosave";
import type { FileHandleLike } from "./fileIO";
import type { EditorIssue, FieldAssistProvider } from "./issues";
import type { DocumentAnalysis, FuncArgSamples } from "@/src/validate";
import { isInTab, isTabValid, MAIN_TAB, sameTab, tabOfElement, type CanvasTab } from "./tabs";
import { validateFuncName } from "./funcCanvas";
import { defsItemXml, findRootDefs, mulShadowXml, underlayImageXml, type DefsItemTemplate } from "./addTemplates";
import { checkDrop, prepareTemplateXml, resolveAddTarget, type DropMode } from "./treeView";

/** キャンバスの表示方式（spec.md §6.2）: 編集 / プレビュー / 重ね（プレビューの上に選択枠） */
export type CanvasMode = "edit" | "preview" | "overlay";

/** 画面の下の欄・メニューに出すお知らせ */
export interface Notice {
    level: "info" | "warning" | "error";
    message: string;
    /** 同じ文でも出し直すための番号 */
    seq: number;
}

/** 警告の一覧などから「この要素・属性へ移動」したときの指定 */
export interface FocusRequest {
    elementId: string;
    attr?: string;
    /** JSON 属性の中のキー（段階4b） */
    key?: string;
    /** 値の中の位置（段階4b。入力欄でこの範囲を選ぶ） */
    range?: readonly [number, number];
    seq: number;
}

/** 読み込んだ JSON（変数リスト・アイコン辞書） */
export interface LoadedJson extends SavedJson {
    /** sample = 起動時に読み込んだサンプル、file = 利用者が読み込んだファイル */
    source: "sample" | "file" | "autosave";
    /** 一時的に書き換える前の値（段階4b。書き換えていなければ無し。元に戻す・一時保存に使う） */
    original?: Record<string, unknown>;
}

/** エディタの状態（変更のたびに新しいオブジェクトになる） */
export interface EditorState {
    doc: SvgDocument;
    /** doc.version の写し（変更の検知に使う） */
    docVersion: number;
    fileName: string;
    /** 上書き保存に使うハンドル */
    fileHandle: FileHandleLike | null;
    /** 保存していない変更があるか（未保存の印） */
    dirty: boolean;
    /** 選択中の要素（最後が主の選択。入力欄はこれを表示する） */
    selection: readonly string[];
    /** Shift での範囲選択の起点 */
    anchorId: string | null;
    /** 閉じている要素 */
    collapsed: ReadonlySet<string>;
    /** エディタ上で非表示にした要素 */
    hidden: ReadonlySet<string>;
    /** エディタ上でロックした要素（キャンバスで選べない・動かせない） */
    locked: ReadonlySet<string>;
    canvasMode: CanvasMode;
    activeTab: CanvasTab;
    /** 編集中のテンプレートがヘッダー用かボディ用か（プレビューの枠の割り当て） */
    templateRole: "header" | "body";
    drawParams: LoadedJson | null;
    iconList: LoadedJson | null;
    /** 重ねるSVG（編集はできない。spec.md §3） */
    overlay: { name: string; text: string } | null;
    langId: number;
    debug: boolean;
    /** 確認の結果（次の段階で src/validate の結果を入れる） */
    issues: readonly EditorIssue[];
    /** 入力欄の補助（変数の候補・その場の評価。次の段階で入れる） */
    fieldAssist: FieldAssistProvider | null;
    focus: FocusRequest | null;
    notice: Notice | null;
    /** 文書全体の確認の解析結果（段階4b。validation.ts が入れる。入力欄・関数の引数の一覧が使う） */
    analysis: DocumentAnalysis | null;
    /** 関数の引数の試験値（段階4b。spec.md §7。関数名 → 引数名 → 変数リストのパス。SVG には保存しない） */
    funcArgSamples: FuncArgSamples;
    /** キャンバスの頂点の編集（段階3。03-canvas-ops.md）。編集中の要素と選択中の頂点。SVG には保存しない */
    vertexEdit: VertexEditState | null;
}

/** 頂点の編集の状態（段階3）。selected の index は path なら区間の番号、polygon / polyline / line なら点の番号 */
export interface VertexEditState {
    elementId: string;
    selected: { index: number; role: "end" | "c1" | "c2" } | null;
}

/** 文書を開くときの指定 */
export interface OpenOptions {
    fileName: string;
    fileHandle?: FileHandleLike | null;
    templateRole?: "header" | "body";
    /** 開いた時点で未保存の扱いにする（一時保存からの復元など） */
    dirty?: boolean;
}

type Listener = () => void;

/** 新規文書のファイル名 */
export const NEW_FILE_NAME = "untitled.svg";

/** 開いた直後に閉じておく要素（ルート以外の、子を持つ要素） */
function initialCollapsed(doc: SvgDocument): Set<string> {
    const set = new Set<string>();
    const walk = (id: string, depth: number) => {
        const kids = doc.childIds(id);
        if (depth >= 1 && kids.length > 0) set.add(id);
        for (const k of kids) walk(k, depth + 1);
    };
    walk(doc.rootId, 0);
    return set;
}

export class EditorStore {
    private state: EditorState;
    private listeners = new Set<Listener>();
    private unsubscribeDoc: (() => void) | null = null;
    /**
     * 最後にファイルへ保存した（または開いた）ときの文書の状態の番号（doc.stateId）。
     * 段階6: 版（doc.version）ではなく履歴の状態の番号で比べるので、取り消しで保存時点に戻ると未保存の印が消える
     */
    private savedState = 0;
    /** 開いた時点で未保存の扱いか */
    private openedDirty = false;
    private noticeSeq = 0;
    private focusSeq = 0;
    private saver: ReturnType<typeof createDebouncedSaver> | null = null;

    constructor(doc: SvgDocument = SvgDocument.createNew(), opts: OpenOptions = { fileName: NEW_FILE_NAME }) {
        this.state = {
            doc,
            docVersion: doc.version,
            fileName: opts.fileName,
            fileHandle: opts.fileHandle ?? null,
            dirty: opts.dirty ?? false,
            selection: [],
            anchorId: null,
            collapsed: initialCollapsed(doc),
            hidden: new Set(),
            locked: new Set(),
            canvasMode: "edit",
            activeTab: MAIN_TAB,
            templateRole: opts.templateRole ?? "body",
            drawParams: null,
            iconList: null,
            overlay: null,
            langId: 0,
            debug: false,
            issues: [],
            fieldAssist: null,
            focus: null,
            notice: null,
            analysis: null,
            funcArgSamples: {},
            vertexEdit: null,
        };
        this.attachDoc(doc, opts.dirty ?? false);
    }

    // -----------------------------------------------------------------------
    // 購読（useSyncExternalStore 用）
    // -----------------------------------------------------------------------

    getState = (): EditorState => this.state;

    subscribe = (listener: Listener): (() => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };

    /** 状態の一部を書き換えて通知する */
    private set(patch: Partial<EditorState>): void {
        this.state = { ...this.state, ...patch };
        for (const l of Array.from(this.listeners)) l();
        this.scheduleAutosave();
    }

    /** 主の選択（入力欄に表示する要素） */
    get primaryId(): string | null {
        const s = this.state.selection;
        return s.length > 0 ? s[s.length - 1] : null;
    }

    // -----------------------------------------------------------------------
    // 文書
    // -----------------------------------------------------------------------

    /** 文書の変更を購読する（前の文書の購読は外す） */
    private attachDoc(doc: SvgDocument, dirty: boolean): void {
        this.unsubscribeDoc?.();
        this.savedState = doc.stateId;
        this.openedDirty = dirty;
        this.unsubscribeDoc = doc.subscribe((e) => this.onDocChange(e));
    }

    /** 文書が変わった: 版を写し、消えた要素を選択・開閉などから外す */
    private onDocChange(e: ChangeEvent): void {
        const { doc } = this.state;
        const alive = (id: string) => doc.getElement(id) !== null;
        const selection = this.state.selection.filter(alive);
        this.set({
            docVersion: e.version,
            dirty: this.openedDirty || doc.stateId !== this.savedState,
            selection: selection.length === this.state.selection.length ? this.state.selection : selection,
            anchorId: this.state.anchorId && alive(this.state.anchorId) ? this.state.anchorId : null,
            activeTab: isTabValid(doc, this.state.activeTab) ? this.state.activeTab : MAIN_TAB,
        });
    }

    /** 文書を開く（文字列なら解析する）。解析できなければお知らせを出して false */
    open(source: string | SvgDocument, opts: OpenOptions): boolean {
        let doc: SvgDocument;
        if (typeof source === "string") {
            const r = SvgDocument.parse(source);
            if (!r.ok) {
                this.notify("error", `${opts.fileName} を開けません: ${r.message}`);
                return false;
            }
            doc = r.doc;
        } else {
            doc = source;
        }
        this.attachDoc(doc, opts.dirty ?? false);
        this.set({
            doc,
            docVersion: doc.version,
            fileName: opts.fileName,
            fileHandle: opts.fileHandle ?? null,
            dirty: opts.dirty ?? false,
            selection: [],
            anchorId: null,
            collapsed: initialCollapsed(doc),
            hidden: new Set(),
            locked: new Set(),
            activeTab: MAIN_TAB,
            templateRole: opts.templateRole ?? this.state.templateRole,
            issues: [],
            focus: null,
            // 確認の解析結果と関数の引数の試験値は文書ごと（段階4b）
            analysis: null,
            funcArgSamples: {},
        });
        return true;
    }

    /** 新規文書（viewBox と空の defs だけ。spec.md §10） */
    newDocument(): void {
        this.open(SvgDocument.createNew(), { fileName: NEW_FILE_NAME, templateRole: this.state.templateRole });
    }

    /** ファイルへ保存した（未保存の印を消す） */
    markSaved(fileName: string, handle: FileHandleLike | null): void {
        this.savedState = this.state.doc.stateId;
        this.openedDirty = false;
        this.set({ fileName, fileHandle: handle, dirty: false });
    }

    undo(): boolean {
        const ok = this.state.doc.undo();
        if (!ok) this.notify("info", "取り消す操作がありません");
        return ok;
    }

    redo(): boolean {
        const ok = this.state.doc.redo();
        if (!ok) this.notify("info", "やり直す操作がありません");
        return ok;
    }

    // -----------------------------------------------------------------------
    // 選択・開閉・表示・ロック
    // -----------------------------------------------------------------------

    /** 選択を置き換える（主の選択は最後の要素） */
    select(ids: readonly string[], anchorId: string | null = ids.length > 0 ? ids[ids.length - 1] : null): void {
        const { doc } = this.state;
        const valid = ids.filter((id) => doc.getElement(id) !== null);
        // 段階5: 主の選択が別のタブの要素なら、そのタブへ切り替える（そのタブに属さない選択は外す）
        const primary = valid[valid.length - 1];
        if (primary && !isInTab(doc, primary, this.state.activeTab)) {
            const tab = tabOfElement(doc, primary);
            this.set({ activeTab: tab, selection: valid.filter((id) => isInTab(doc, id, tab)), anchorId, vertexEdit: null });
            return;
        }
        this.set({ selection: valid, anchorId });
    }

    /** 1つを選択に足す・外す（Ctrl+クリック） */
    toggleSelect(id: string): void {
        const s = this.state.selection;
        this.set({ selection: s.includes(id) ? s.filter((x) => x !== id) : [...s, id], anchorId: id });
    }

    /** 範囲選択の結果を入れる（Shift+クリック。起点はそのまま） */
    selectRange(ids: readonly string[], target: string): void {
        // 主の選択はクリックした要素にする
        const rest = ids.filter((x) => x !== target);
        this.set({ selection: [...rest, target] });
    }

    clearSelection(): void {
        this.set({ selection: [], anchorId: null });
    }

    toggleCollapsed(id: string): void {
        this.set({ collapsed: toggled(this.state.collapsed, id) });
    }

    /** 全部を開く・閉じる */
    setAllCollapsed(collapse: boolean): void {
        this.set({ collapsed: collapse ? initialCollapsed(this.state.doc) : new Set() });
    }

    /** 要素が見えるように祖先を開く（キャンバスで選んだときなど） */
    reveal(id: string): void {
        const { doc } = this.state;
        const next = new Set(this.state.collapsed);
        let changed = false;
        for (let p = doc.parentId(id); p; p = doc.parentId(p)) {
            if (next.delete(p)) changed = true;
        }
        if (changed) this.set({ collapsed: next });
    }

    toggleHidden(id: string): void {
        this.set({ hidden: toggled(this.state.hidden, id) });
    }

    toggleLocked(id: string): void {
        this.set({ locked: toggled(this.state.locked, id) });
    }

    // -----------------------------------------------------------------------
    // 表示・プレビューの設定
    // -----------------------------------------------------------------------

    setCanvasMode(mode: CanvasMode): void {
        this.set({ canvasMode: mode });
    }

    /** タブを切り替える（段階5: そのタブに属さない選択と頂点の編集は外す） */
    setActiveTab(tab: CanvasTab): void {
        const { doc } = this.state;
        const next = isTabValid(doc, tab) ? tab : MAIN_TAB;
        if (sameTab(next, this.state.activeTab)) return;
        const selection = this.state.selection.filter((id) => isInTab(doc, id, next));
        this.set({
            activeTab: next,
            selection,
            anchorId: selection.length > 0 ? selection[selection.length - 1] : null,
            vertexEdit: this.state.vertexEdit && selection.includes(this.state.vertexEdit.elementId) ? this.state.vertexEdit : null,
        });
    }

    /** 名前で関数のタブを開く（呼び出しの「この関数を開く」。見つからなければお知らせを出して false） */
    openFunction(name: string): boolean {
        const def = findFuncDef(this.state.doc, name);
        if (!def) {
            this.notify("warning", `関数「${name}」の定義がありません`);
            return false;
        }
        this.setActiveTab({ kind: "func", defId: def.id });
        return true;
    }

    // -----------------------------------------------------------------------
    // 段階5: 関数の作成・名前の変更・削除（spec.md §7）
    // -----------------------------------------------------------------------

    /** 新しい関数を作り、そのタブを開く（svg 直下の末尾。funcArea の左上は (0, 0)） */
    createFunction(name: string, size: { width: number; height: number }): Result<{ id: string; areaId: string }> {
        const n = name.trim();
        const why = validateFuncName(this.state.doc, n);
        if (why) return this.report({ ok: false, message: why });
        const r = this.report(addFuncDef(this.state.doc, n, size));
        if (r.ok) {
            this.setActiveTab({ kind: "func", defId: r.id });
            this.notify("info", `関数「${n}」を作りました`);
        }
        return r;
    }

    /** 関数の名前を変える（呼び出し側の lcd-funcCall も書き換える。1回の取り消しで戻る） */
    renameFunction(defId: string, name: string): Result<{ updatedCalls: number }> {
        const n = name.trim();
        const why = validateFuncName(this.state.doc, n, defId);
        if (why) return this.report({ ok: false, message: why });
        const r = this.report(renameFuncDef(this.state.doc, defId, n));
        if (r.ok) this.notify("info", `関数の名前を「${n}」に変えました${r.updatedCalls > 0 ? `（呼び出し ${r.updatedCalls} 個も変更）` : ""}`);
        return r;
    }

    /** 関数を削除する（呼び出しは残す。残った呼び出しの数を知らせる） */
    deleteFunction(defId: string): Result<{ remainingCalls: number }> {
        const r = this.report(deleteFuncDef(this.state.doc, defId));
        if (r.ok) {
            this.notify(
                r.remainingCalls > 0 ? "warning" : "info",
                r.remainingCalls > 0 ? `関数を削除しました。呼び出しが ${r.remainingCalls} 個残っています（描かれません）` : "関数を削除しました",
            );
        }
        return r;
    }

    setTemplateRole(role: "header" | "body"): void {
        this.set({ templateRole: role });
    }

    setDrawParams(v: LoadedJson | null): void {
        this.set({ drawParams: v });
    }

    setIconList(v: LoadedJson | null): void {
        this.set({ iconList: v });
    }

    setOverlay(v: { name: string; text: string } | null): void {
        this.set({ overlay: v });
    }

    setLangId(langId: number): void {
        this.set({ langId });
    }

    setDebug(debug: boolean): void {
        this.set({ debug });
    }

    /** 頂点の編集を始める・選択中の頂点を変える・終える（null）（段階3） */
    setVertexEdit(v: VertexEditState | null): void {
        this.set({ vertexEdit: v });
    }

    // -----------------------------------------------------------------------
    // 確認の結果・入力欄の補助（次の段階で繋ぐ受け口）
    // -----------------------------------------------------------------------

    /** 確認の結果を入れる（警告の一覧・ツリーの印・入力欄のメッセージに出る） */
    setIssues(issues: readonly EditorIssue[]): void {
        this.set({ issues });
    }

    /** 入力欄の補助（変数の候補・その場の評価）を差し込む */
    setFieldAssist(provider: FieldAssistProvider | null): void {
        this.set({ fieldAssist: provider });
    }

    /** 要素（と属性）へ移動する: 選択し、ツリーを開き、入力欄の該当の欄へ移る（extra は JSON のキー・値の中の位置） */
    focusOn(elementId: string, attr?: string, extra: { key?: string; range?: readonly [number, number] } = {}): void {
        const { doc } = this.state;
        if (!doc.getElement(elementId)) return;
        this.reveal(elementId);
        // 段階5: 別のタブの要素なら、そのタブへ切り替える
        const tab = isInTab(doc, elementId, this.state.activeTab) ? this.state.activeTab : tabOfElement(doc, elementId);
        const vertexEdit = sameTab(tab, this.state.activeTab) ? this.state.vertexEdit : null;
        this.set({ activeTab: tab, vertexEdit, selection: [elementId], anchorId: elementId, focus: { elementId, attr, ...extra, seq: ++this.focusSeq } });
    }

    // -----------------------------------------------------------------------
    // 段階4b: 確認の解析結果・変数リストの一時的な書き換え・関数の引数の試験値
    // -----------------------------------------------------------------------

    /** 確認の解析結果と結果の一覧をまとめて入れる（通知は1回） */
    setAnalysis(analysis: DocumentAnalysis | null, issues: readonly EditorIssue[]): void {
        this.set({ analysis, issues });
    }

    /** 変数リストの値を一時的に書き換える（元の値は original に残す。プレビューと確認に反映される） */
    editDrawParams(value: Record<string, unknown>): void {
        const dp = this.state.drawParams;
        if (!dp) return;
        const original = dp.original ?? dp.value;
        this.set({ drawParams: { ...dp, value, original } });
    }

    /** 一時的な書き換えを元に戻す */
    revertDrawParams(): void {
        const dp = this.state.drawParams;
        if (!dp || !dp.original) return;
        this.set({ drawParams: { name: dp.name, source: dp.source, value: dp.original } });
    }

    /** 関数の引数の試験値を設定する（path が null か空なら外す） */
    setFuncArgSample(funcName: string, argName: string, path: string | null): void {
        const cur = this.state.funcArgSamples;
        const args: Record<string, string> = { ...(cur[funcName] ?? {}) };
        if (path === null || path.trim() === "") delete args[argName];
        else args[argName] = path.trim();
        const next: Record<string, Readonly<Record<string, string>>> = { ...cur };
        if (Object.keys(args).length === 0) delete next[funcName];
        else next[funcName] = args;
        this.set({ funcArgSamples: next });
    }

    /** お知らせを出す */
    notify(level: Notice["level"], message: string): void {
        this.set({ notice: { level, message, seq: ++this.noticeSeq } });
    }

    // -----------------------------------------------------------------------
    // 要素の操作（ツリー・メニューから）
    // -----------------------------------------------------------------------

    /** 結果が失敗ならお知らせを出す */
    private report<T extends object>(r: Result<T>): Result<T> {
        if (!r.ok) this.notify("error", r.message);
        return r;
    }

    /**
     * 種類のひな形を追加する（選択中の要素の中、またはその直後。treeView.resolveAddTarget）。
     * 置けない場所（no）なら追加しない。描かれない場所（warn）は警告つきで追加する。
     */
    addKind(kind: KindId): Result<{ ids: string[] }> {
        return this.addXml(prepareTemplateXml(kind), kind);
    }

    /** XML 断片を追加先に入れる（固定画像などひな形以外のとき） */
    addXml(xml: string, kind: KindId): Result<{ ids: string[] }> {
        const { doc, activeTab } = this.state;
        // 段階5: 何も選んでいないとき、関数のタブではその関数定義の末尾に追加する
        const target = resolveAddTarget(doc, this.primaryId, activeTab.kind === "func" ? activeTab.defId : null);
        const placement = getPlacement(target.parentKind, kind, { insideContainer: target.insideContainer });
        if (placement.level === "no") return this.report({ ok: false, message: placement.reason });
        const r = doc.insertXml(xml, target.afterId ? { afterId: target.afterId } : { parentId: target.parentId });
        if (!r.ok) return this.report(r);
        if (placement.level === "warn") this.notify("warning", placement.reason);
        // 追加した要素を選び、見えるように親を開く
        const next = new Set(this.state.collapsed);
        next.delete(target.parentId);
        this.set({ collapsed: next });
        this.select(r.ids);
        this.reveal(r.ids[0]);
        return r;
    }

    // -----------------------------------------------------------------------
    // 段階6: defs の項目・乗算影・下絵の追加
    // -----------------------------------------------------------------------

    /** svg 直下の defs（無ければ svg の先頭に作る。呼び出し側の transaction の中で使う） */
    private ensureRootDefs(): string {
        const { doc } = this.state;
        const found = findRootDefs(doc);
        if (found) return found;
        const r = doc.insertXml("<defs/>", { parentId: doc.rootId, index: 0 });
        if (!r.ok) throw new Error(r.message);
        return r.ids[0];
    }

    /** defs にグラデーション・フィルターのひな形を足して選ぶ（defs が無ければ作る） */
    addDefsItem(kind: DefsItemTemplate): Result<{ ids: string[] }> {
        const { doc } = this.state;
        let res = { ok: false, message: "追加できません" } as Result<{ ids: string[] }>;
        try {
            res = doc.transaction(`定義の追加 ${kind}`, () => {
                const defsId = this.ensureRootDefs();
                return doc.insertXml(defsItemXml(doc, kind).xml, { parentId: defsId });
            });
        } catch (e) {
            res = { ok: false, message: String(e) };
        }
        if (res.ok) {
            // 2つ目以降の defs を選んでいたときは、最初の defs に足したことを知らせる（エンジンは最初の defs だけを読む）
            const p = this.primaryId;
            const firstDefs = findRootDefs(doc);
            if (p && p !== firstDefs && doc.kindOf(p) === "defs") this.notify("info", "2つ目以降の defs はエンジンに読まれないため、最初の defs に足しました");
            this.select(res.ids);
            this.reveal(res.ids[0]);
        }
        return this.report(res);
    }

    /** 乗算影の定義を追加する（影のグラデーションも defs に足す。追加先は選択中の要素の中・直後） */
    addMulShadow(): Result<{ ids: string[] }> {
        const { doc, activeTab } = this.state;
        const target = resolveAddTarget(doc, this.primaryId, activeTab.kind === "func" ? activeTab.defId : null);
        const placement = getPlacement(target.parentKind, "mulShadow", { insideContainer: target.insideContainer });
        if (placement.level === "no") return this.report({ ok: false, message: placement.reason });
        const t = mulShadowXml(doc);
        const res = doc.transaction("乗算影の追加", (): Result<{ ids: string[] }> => {
            const defsId = this.ensureRootDefs();
            const g = doc.insertXml(t.gradientXml, { parentId: defsId });
            if (!g.ok) return g;
            return this.addXml(t.shadowXml, "mulShadow");
        });
        if (res.ok) this.notify("info", `乗算影「${t.name}」とグラデーション「${t.gradientId}」を追加しました（図形・group などの shadowId に「${t.name}」と書くと使われます）`);
        return res;
    }

    /** 下絵の画像を svg 直下の末尾に追加する（lcdParts なし。描画されない） */
    addUnderlayImage(img: { dataUrl: string; naturalWidth: number; naturalHeight: number }): Result<{ ids: string[] }> {
        const { doc } = this.state;
        const r = doc.insertXml(underlayImageXml(img), { parentId: doc.rootId });
        if (r.ok) {
            this.select(r.ids);
            this.reveal(r.ids[0]);
        }
        return this.report(r);
    }

    /** 選択中の要素を削除する */
    removeSelected(): Result {
        const ids = this.state.selection.filter((id) => id !== this.state.doc.rootId);
        if (ids.length === 0) return { ok: false, message: "削除する要素が選ばれていません" };
        return this.report(this.state.doc.remove(ids));
    }

    /** 主の選択を複製する */
    duplicateSelected(): Result<{ id: string }> {
        const id = this.primaryId;
        if (!id || id === this.state.doc.rootId) return { ok: false, message: "複製する要素が選ばれていません" };
        const r = this.report(this.state.doc.duplicate(id));
        if (r.ok) this.select([r.id]);
        return r;
    }

    /** 同じ親の中で1つ前・後ろへ動かす（重なり順。後ろほど上に描かれる） */
    moveBy(id: string, delta: -1 | 1): Result {
        const { doc } = this.state;
        const p = doc.parentId(id);
        if (!p) return { ok: false, message: "ルートは動かせません" };
        const sibs = doc.childIds(p);
        const i = sibs.indexOf(id);
        const j = i + delta;
        if (j < 0 || j >= sibs.length) return { ok: false, message: "これ以上動かせません" };
        // reorder の番号は「動かす要素を外した後」で数える
        return this.report(doc.reorder(id, j));
    }

    /** ドラッグ&ドロップで動かす（置けない場所は不可、描かれない場所は警告） */
    moveTo(dragId: string, targetId: string, mode: DropMode): Result {
        const { doc } = this.state;
        const check = checkDrop(doc, dragId, targetId, mode);
        if (!check.allowed || !check.position) {
            return this.report({ ok: false, message: check.placement.level === "ok" ? "移動できません" : check.placement.reason });
        }
        const r = this.report(doc.move(dragId, check.position));
        if (r.ok && check.placement.level === "warn") this.notify("warning", check.placement.reason);
        if (r.ok && mode === "inside") this.reveal(dragId);
        return r;
    }

    // -----------------------------------------------------------------------
    // 自動の一時保存
    // -----------------------------------------------------------------------

    /** 一時保存の中身を作る */
    makeAutosaveRecord(): AutosaveRecord {
        const s = this.state;
        return {
            format: 1,
            text: s.doc.serialize(),
            fileName: s.fileName,
            templateRole: s.templateRole,
            dirty: s.dirty,
            savedAt: Date.now(),
            // 一時的な書き換え（段階4b）は保存しない（元の値を保存する）
            drawParams:
                s.drawParams && s.drawParams.source !== "sample"
                    ? { name: s.drawParams.name, value: s.drawParams.original ?? s.drawParams.value }
                    : null,
            iconList: s.iconList && s.iconList.source !== "sample" ? { name: s.iconList.name, value: s.iconList.value } : null,
            overlay: s.overlay,
        };
    }

    /** 一時保存を始める（状態が変わるたびに delayMs 後に保存）。戻り値は止める関数 */
    startAutosave(backend: AutosaveBackend, delayMs = 800): () => void {
        this.saver = createDebouncedSaver(backend, delayMs, (e) => this.notify("warning", `一時保存に失敗しました: ${String(e)}`));
        return () => {
            void this.saver?.flush();
            this.saver = null;
        };
    }

    /** 予約中の一時保存をすぐ行う */
    flushAutosave(): Promise<void> {
        return this.saver?.flush() ?? Promise.resolve();
    }

    private lastAutosaveKey = "";

    /** 保存すべき変化があれば一時保存を予約する（選択などエディタ上だけの変化では保存しない） */
    private scheduleAutosave(): void {
        if (!this.saver) return;
        const s = this.state;
        // 文書・ファイル名・資源のどれかが変わったときだけ
        const key = [s.docVersion, s.fileName, s.templateRole, s.dirty, s.drawParams?.name, s.iconList?.name, s.overlay?.name, docKey(s.doc)].join("|");
        if (key === this.lastAutosaveKey) return;
        this.lastAutosaveKey = key;
        this.saver.schedule(() => this.makeAutosaveRecord());
    }

    /** 一時保存から復元する */
    restore(record: AutosaveRecord): boolean {
        const ok = this.open(record.text, {
            fileName: record.fileName,
            templateRole: record.templateRole,
            dirty: record.dirty,
        });
        if (!ok) return false;
        if (record.drawParams) this.setDrawParams({ ...record.drawParams, source: "autosave" });
        if (record.iconList) this.setIconList({ ...record.iconList, source: "autosave" });
        if (record.overlay) this.setOverlay(record.overlay);
        return true;
    }
}

/** 文書オブジェクトごとの番号（別の文書を開いたことを一時保存の判定で区別する） */
const docKeys = new WeakMap<SvgDocument, number>();
let docKeySeq = 0;
function docKey(doc: SvgDocument): number {
    let k = docKeys.get(doc);
    if (k === undefined) {
        k = ++docKeySeq;
        docKeys.set(doc, k);
    }
    return k;
}

/** 集合に入れる・外すを切り替えた新しい集合 */
function toggled(set: ReadonlySet<string>, id: string): Set<string> {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
}
