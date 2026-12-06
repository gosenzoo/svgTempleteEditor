// ============================================================
// 参照の選択肢（段階6。docs/design/06-finishing.md §3）。React に依存しない。
// 入力欄で、文書の中の参照先から値を選べるようにする:
//   - lcd-funcCall（ref: funcName）: 関数定義の名前
//   - shadowId（ref: shadowId）: 乗算影（lcdParts="mulShadow"）の名前。カンマ区切りで複数指定できる
//   - mulShadow の fill（ref: defsUrl）・色の欄（fill など）: defs の中のグラデーション（url(#id)）
//   - lcd-numKey（ref: numPreset）: ナンバリングのプリセットのキー（engineAdapter の getPresetKeys）
// ============================================================
import { listFuncDefs, type SvgDocument } from "@/src/model";
import type { AttrDef } from "@/src/schema";

/** 選択肢の1件 */
export interface RefOption {
    /** 欄に入れる値 */
    value: string;
    /** 表示 */
    label: string;
    /** 補足（グラデーションの種類など） */
    note?: string;
}

/** 選択肢の出し方: single = 値を置き換える、multi = カンマ区切りの一覧に足す・外す */
export interface RefOptions {
    mode: "single" | "multi";
    options: RefOption[];
    /** 選択肢が無いときの案内 */
    emptyMessage: string;
}

/** 関数定義の名前（重複は1つ。文書順） */
export function listFuncNames(doc: SvgDocument): string[] {
    const out: string[] = [];
    for (const d of listFuncDefs(doc)) if (d.name && !out.includes(d.name)) out.push(d.name);
    return out;
}

/** 乗算影の名前（lcdParts="mulShadow" の shadowId。重複は1つ。文書順） */
export function listShadowNames(doc: SvgDocument): string[] {
    const out: string[] = [];
    for (const el of Array.from(doc.root.querySelectorAll('[lcdParts="mulShadow"]'))) {
        const n = el.getAttribute("shadowId");
        if (n && !out.includes(n)) out.push(n);
    }
    return out;
}

/** defs の中のグラデーション（id のある linearGradient / radialGradient） */
export function listGradients(doc: SvgDocument): Array<{ id: string; tag: string }> {
    const out: Array<{ id: string; tag: string }> = [];
    for (const el of Array.from(doc.root.querySelectorAll("linearGradient, radialGradient"))) {
        const id = el.getAttribute("id");
        if (id && !out.some((o) => o.id === id)) out.push({ id, tag: el.localName });
    }
    return out;
}

/** カンマ区切りの一覧を名前の配列にする（空白を除き、空の項目は捨てる） */
export function splitIdList(value: string | null | undefined): string[] {
    return (value ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s !== "");
}

/** カンマ区切りの一覧で、名前を足す・外す（ある名前なら外す）。空になったら null（属性を消す） */
export function toggleInIdList(value: string | null | undefined, name: string): string | null {
    const list = splitIdList(value);
    const next = list.includes(name) ? list.filter((n) => n !== name) : [...list, name];
    return next.length > 0 ? next.join(",") : null;
}

/**
 * 属性の定義から、参照の選択肢を作る（参照でない欄なら null）。
 * @param presetKeys ナンバリングのプリセットのキー（エンジンを読み込む前は null）
 */
export function refOptionsFor(doc: SvgDocument, def: AttrDef, presetKeys: readonly string[] | null): RefOptions | null {
    switch (def.ref) {
        case "funcName":
            return {
                mode: "single",
                options: listFuncNames(doc).map((n) => ({ value: n, label: n })),
                emptyMessage: "関数がありません（キャンバスのタブの「＋」で作ります）",
            };
        case "shadowId":
            if (def.type.kind !== "idList") break;
            return {
                mode: "multi",
                options: listShadowNames(doc).map((n) => ({ value: n, label: n })),
                emptyMessage: "乗算影（mulShadow）の定義がありません（要素ツリーの＋追加で作ります）",
            };
        case "defsUrl":
            return gradientOptions(doc);
        case "numPreset":
            return {
                mode: "single",
                options: (presetKeys ?? []).map((k) => ({ value: k, label: k })),
                emptyMessage: presetKeys ? "プリセットがありません" : "プリセットを読み込み中です",
            };
        default:
            break;
    }
    // 色の欄（fill・stroke・stop-color など）はグラデーションも選べる
    // （目印の色 = editorOnly は描画されないので出さない）
    if (def.type.kind === "color" && (def.name === "fill" || def.name === "stroke") && def.status !== "editorOnly") return gradientOptions(doc);
    return null;
}

/** グラデーションの選択肢（url(#id)） */
function gradientOptions(doc: SvgDocument): RefOptions {
    return {
        mode: "single",
        options: listGradients(doc).map((g) => ({ value: `url(#${g.id})`, label: g.id, note: g.tag })),
        emptyMessage: "グラデーションがありません（defs を選んで＋追加で作ります）",
    };
}
