// エディタの状態（ストア）の試験
import { afterEach, describe, expect, it, vi } from "vitest";
import { SvgDocument } from "@/src/model";
import { createMemoryBackend, isAutosaveRecord } from "./autosave";
import { EditorStore, NEW_FILE_NAME } from "./store";

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
  <defs/>
  <g id="grp" lcdParts="group"><rect lcdParts="groupArea" x="0" y="0" width="10" height="10"/>
    <rect id="a" lcdParts="textBox" lcdText="a" x="0" y="0" width="10" height="10"/>
    <rect id="b" lcdParts="textBox" lcdText="b" x="0" y="0" width="10" height="10"/>
  </g>
  <g id="slot" lcdParts="slot" slotNum="2"><rect lcdParts="slotArea" x="0" y="0" width="10" height="10"/></g>
</svg>`;

function setup() {
    const store = new EditorStore();
    store.open(SVG, { fileName: "t.svg", templateRole: "body" });
    const s = () => store.getState();
    const id = (v: string) => s().doc.idOf(s().doc.root.querySelector(`#${v}`)!);
    return { store, s, id };
}

afterEach(() => {
    vi.useRealTimers();
});

describe("文書", () => {
    it("新規・開く", () => {
        const store = new EditorStore();
        expect(store.getState().fileName).toBe(NEW_FILE_NAME);
        expect(store.getState().doc.serialize()).toContain("<defs/>");
        expect(store.open("<bad", { fileName: "x.svg" })).toBe(false);
        expect(store.getState().notice?.level).toBe("error");
        expect(store.getState().fileName).toBe(NEW_FILE_NAME);
        expect(store.open(SVG, { fileName: "t.svg" })).toBe(true);
        expect(store.getState().fileName).toBe("t.svg");
        // ルート以外の子を持つ要素は閉じて開く
        expect(store.getState().collapsed.size).toBe(2);
    });
    it("変更の通知で版と未保存の印が変わる。保存で消える", () => {
        const { store, s, id } = setup();
        const listener = vi.fn();
        store.subscribe(listener);
        expect(s().dirty).toBe(false);
        s().doc.setAttribute(id("a"), "x", "5");
        expect(listener).toHaveBeenCalled();
        expect(s().docVersion).toBe(s().doc.version);
        expect(s().dirty).toBe(true);
        store.markSaved("u.svg", null);
        expect(s().dirty).toBe(false);
        expect(s().fileName).toBe("u.svg");
        store.undo();
        expect(s().dirty).toBe(true);
        expect(s().doc.getAttribute(id("a"), "x")).toBe("0");
    });
    it("取り消すものが無いときはお知らせ", () => {
        const { store, s } = setup();
        expect(store.undo()).toBe(false);
        expect(s().notice?.message).toContain("取り消す操作");
    });
});

describe("選択", () => {
    it("選択・Ctrl・範囲・削除された要素は外れる", () => {
        const { store, s, id } = setup();
        store.select([id("a")]);
        expect(store.primaryId).toBe(id("a"));
        store.toggleSelect(id("b"));
        expect(s().selection).toEqual([id("a"), id("b")]);
        store.toggleSelect(id("a"));
        expect(s().selection).toEqual([id("b")]);
        store.selectRange([id("a"), id("b")], id("a"));
        expect(store.primaryId).toBe(id("a"));
        const a = id("a");
        store.removeSelected();
        expect(s().doc.getElement(a)).toBeNull();
        expect(s().selection).toEqual([]);
        // 取り消すと要素は戻る（同じ ID）
        store.undo();
        expect(s().doc.getElement(a)).not.toBeNull();
    });
    it("開閉・表示・ロック・移動の指定", () => {
        const { store, s, id } = setup();
        expect(s().collapsed.has(id("grp"))).toBe(true);
        store.reveal(id("a"));
        expect(s().collapsed.has(id("grp"))).toBe(false);
        store.toggleHidden(id("a"));
        store.toggleLocked(id("b"));
        expect(s().hidden.has(id("a"))).toBe(true);
        expect(s().locked.has(id("b"))).toBe(true);
        // 非表示・ロックは SVG に書き出さない
        expect(s().doc.serialize()).toBe(SVG);
        store.focusOn(id("b"), "x");
        expect(s().selection).toEqual([id("b")]);
        expect(s().focus).toMatchObject({ elementId: id("b"), attr: "x" });
    });
    it("確認の結果と入力欄の補助の受け口", () => {
        const { store, s, id } = setup();
        store.setIssues([{ elementId: id("a"), attr: "lcdText", level: "warning", message: "m" }]);
        expect(s().issues.length).toBe(1);
        const p = () => ({ suggestions: ["whole.name"] });
        store.setFieldAssist(p);
        expect(s().fieldAssist).toBe(p);
        // 別の文書を開くと確認の結果は消える
        store.newDocument();
        expect(s().issues).toEqual([]);
    });
});

describe("要素の操作", () => {
    it("追加: 選択中の入れ物の中に入れ、追加した要素を選ぶ", () => {
        const { store, s, id } = setup();
        store.select([id("grp")]);
        const r = store.addKind("textBox");
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(s().selection).toEqual(r.ids);
        expect(s().doc.parentId(r.ids[0])).toBe(id("grp"));
        expect(s().collapsed.has(id("grp"))).toBe(false);
    });
    it("追加: 置けない種類は追加しない、描かれない種類は警告つき", () => {
        const { store, s, id } = setup();
        store.select([id("grp")]);
        const before = s().doc.serialize();
        const r = store.addKind("funcDef");
        expect(r.ok).toBe(false);
        expect(s().doc.serialize()).toBe(before);
        store.select([id("slot")]);
        const w = store.addKind("static");
        expect(w.ok).toBe(true);
        expect(s().notice?.level).toBe("warning");
    });
    it("複製・上下の並べ替え・ドラッグ&ドロップ", () => {
        const { store, s, id } = setup();
        store.select([id("a")]);
        const d = store.duplicateSelected();
        expect(d.ok).toBe(true);
        const kids = () => s().doc.childIds(id("grp"));
        expect(kids().length).toBe(4);
        store.moveBy(id("b"), -1);
        // [groupArea, a, a の複製, b] → b を1つ前へ
        expect(kids().indexOf(id("b"))).toBe(2);
        expect(store.moveBy(kids()[0], -1).ok).toBe(false);
        // b を slot の中へ（textBox は slot に置ける）
        expect(store.moveTo(id("b"), id("slot"), "inside").ok).toBe(true);
        expect(s().doc.parentId(id("b"))).toBe(id("slot"));
        // groupArea を slot の中へは警告つき
        const area = s().doc.childIds(id("grp"))[0];
        expect(store.moveTo(area, id("slot"), "inside").ok).toBe(true);
        expect(s().notice?.level).toBe("warning");
        // defs を group の中へは不可
        const defs = s().doc.idOf(s().doc.root.querySelector("defs")!);
        expect(store.moveTo(defs, id("grp"), "inside").ok).toBe(false);
    });
});

describe("自動の一時保存", () => {
    it("文書が変わると待ってから保存し、復元できる", async () => {
        vi.useFakeTimers();
        const { store, s, id } = setup();
        const backend = createMemoryBackend();
        store.startAutosave(backend, 500);
        s().doc.setAttribute(id("a"), "x", "7");
        expect(backend.record).toBeNull();
        await vi.advanceTimersByTimeAsync(600);
        expect(backend.record).not.toBeNull();
        expect(isAutosaveRecord(backend.record)).toBe(true);
        expect(backend.record!.text).toContain('x="7"');
        expect(backend.record!.dirty).toBe(true);
        // 選択だけの変化では保存し直さない
        const savedAt = backend.record!.savedAt;
        store.select([id("a")]);
        await vi.advanceTimersByTimeAsync(600);
        expect(backend.record!.savedAt).toBe(savedAt);
        // 変数リスト（ファイル）は一緒に保存、サンプルは保存しない
        store.setDrawParams({ name: "dp.json", value: { a: 1 }, source: "file" });
        await vi.advanceTimersByTimeAsync(600);
        expect(backend.record!.drawParams).toEqual({ name: "dp.json", value: { a: 1 } });

        const store2 = new EditorStore();
        expect(store2.restore(backend.record!)).toBe(true);
        expect(store2.getState().doc.serialize()).toBe(s().doc.serialize());
        expect(store2.getState().fileName).toBe("t.svg");
        expect(store2.getState().dirty).toBe(true);
        expect(store2.getState().drawParams?.source).toBe("autosave");
        // 復元した文書を編集してもまだ未保存
        store2.getState().doc.setAttribute(store2.getState().doc.rootId, "width", "1");
        expect(store2.getState().dirty).toBe(true);
    });
    it("壊れた記録は一時保存として扱わない", () => {
        expect(isAutosaveRecord(null)).toBe(false);
        expect(isAutosaveRecord({ format: 2, text: "", fileName: "", savedAt: 0 })).toBe(false);
    });
    it("SvgDocument をそのまま開ける", () => {
        const store = new EditorStore();
        const doc = SvgDocument.createNew("0 0 100 100");
        store.open(doc, { fileName: "n.svg" });
        expect(store.getState().doc).toBe(doc);
    });
});
