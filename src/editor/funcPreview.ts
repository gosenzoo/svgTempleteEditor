// ============================================================
// 関数のタブのプレビュー（段階5。spec.md §7、docs/design/05-functions.md §5）。React に依存しない。
// 関数だけを描く仮のSVGを組み立て、エンジンに渡す drawParams の複製と一緒に返す。
//
// 組み立て方:
//   - 元の文書のルートを複製し、svg 直下は defs・全部の関数定義・svg 直下の mulShadow だけを残す
//     （関数の中から別の関数を呼ぶ・影やグラデーションを参照するため）
//   - 本体の代わりに「その関数を funcArea と同じ位置・大きさで1回呼び出す」要素を置く（倍率 1 なので原寸）
//   - viewBox は関数のタブの表示範囲（funcArea に少し余白）
//   - $引数 を使い、試験値が1つでも設定されている関数は、lcd-arg が arrange・slot の中でしか働かないので
//       <g lcdParts="arrange"> (arrangeArea = funcArea)
//         <g lcdParts="group" lcd-arg="引数1:__svgte.引数1"> (groupArea = funcArea)
//           <g lcdParts="group" lcd-arg="引数2:__svgte.引数2"> … (引数ごとに入れ子)
//             <rect lcd-funcCall="名前" …funcArea…/>
//     で包み、drawParams の複製に __svgte: { 引数名: [試験値の実体] } を足す。
//     arrange の子は groupArea 付きの group 1つで、大きさが arrangeArea と同じなので、整列・圧縮で位置も大きさも変わらない。
//     関数の中身は group の子として作られるので、group と同じく一番上の要素は整列されない（テンプレートの位置のまま）。
//     lcd-arg は1つの要素に1組だけなので、引数ごとに group を入れ子にする（子の args は親の args を引き継ぐ）。
// ============================================================
import { findFuncDef, funcAreaBox, funcAreaOf, SVG_NS, serializeNode, type SvgDocument } from "@/src/model";
import { resolveDrawParam } from "@/src/validate";
import { formatViewBox } from "./viewport";
import { tabViewBox } from "./tabs";

/** 試験値を入れる drawParams のキー（エディタの仮の名前） */
export const PREVIEW_ARGS_KEY = "__svgte";

/** 引数ごとの試験値の状態 */
export interface FuncPreviewArg {
    name: string;
    /** 試験値（変数リストのパス）。無ければ null */
    path: string | null;
    /** ok = 値を渡した、noSample = 試験値が無い、undefined = パスの値が変数リストに無い */
    state: "ok" | "noSample" | "undefined";
}

export type FuncPreviewResult =
    | {
          ok: true;
          /** エンジンに渡すSVGの文字列 */
          svgText: string;
          /** エンジンに渡す drawParams（複製。試験値を足したもの） */
          drawParams: Record<string, unknown>;
          viewBox: string;
          args: FuncPreviewArg[];
          /** 試験値が無い（または値が無い）引数の名前 */
          missing: string[];
          /** arrange で包んだか（試験値を1つ以上渡したとき） */
          wrapped: boolean;
      }
    | { ok: false; message: string };

export interface FuncPreviewOptions {
    /** 変数リスト（drawParams）。無ければ {} */
    drawParams?: unknown;
    /** 関数が呼び出し側から受け取る $引数（確認の解析結果の externalArgs など） */
    args: readonly string[];
    /** 引数名 → 試験値のパス（store.funcArgSamples[関数名]） */
    samples?: Readonly<Record<string, string>>;
}

/** drawParams を複製する（エンジンが langId などを書き換えるため、呼び出し側の値を守る） */
function cloneJson(v: unknown): Record<string, unknown> {
    if (v === null || v === undefined || typeof v !== "object") return {};
    if (typeof structuredClone === "function") return structuredClone(v) as Record<string, unknown>;
    return JSON.parse(JSON.stringify(v)) as Record<string, unknown>;
}

/**
 * 関数のタブのプレビュー用のSVGと drawParams を組み立てる。
 * @param defId 関数定義（svg 直下の lcd-funcDef の g）の ID
 */
export function buildFuncPreview(doc: SvgDocument, defId: string, options: FuncPreviewOptions): FuncPreviewResult {
    const def = doc.getElement(defId);
    if (!def || def.parentElement !== doc.root || !def.hasAttribute("lcd-funcDef")) return { ok: false, message: "関数定義が見つかりません" };
    const name = def.getAttribute("lcd-funcDef") ?? "";
    const areaEl = funcAreaOf(def);
    if (!areaEl) return { ok: false, message: "funcArea が無い関数はエンジンに登録されないので描けません（funcArea を追加してください）" };
    // 同じ名前の定義が後にもあると、エンジンは後の定義を使う
    const used = findFuncDef(doc, name);
    const shadowedNote = used && used.id !== defId;
    if (shadowedNote) return { ok: false, message: `同じ名前「${name}」の関数が後にもあるため、この定義はエンジンに使われません` };
    const area = funcAreaBox(areaEl);

    // 引数ごとの試験値の実体
    const drawParams = cloneJson(options.drawParams);
    const samples = options.samples ?? {};
    const argVals: Record<string, unknown[]> = {};
    const args: FuncPreviewArg[] = options.args.map((a) => {
        const path = samples[a]?.trim() || null;
        if (!path) return { name: a, path: null, state: "noSample" };
        const v = resolveDrawParam(path, options.drawParams ?? {});
        if (v === undefined) return { name: a, path, state: "undefined" };
        // lcd-arg は配列の要素ごとに複製するので、値1つを要素1つの配列にして渡す
        argVals[a] = [v];
        return { name: a, path, state: "ok" };
    });
    const passed = args.filter((a) => a.state === "ok");
    if (passed.length > 0) {
        const prev = drawParams[PREVIEW_ARGS_KEY];
        drawParams[PREVIEW_ARGS_KEY] = { ...(prev && typeof prev === "object" ? (prev as object) : {}), ...argVals };
    }

    // ルートを複製し、svg 直下は defs・関数定義・mulShadow だけ残す
    const root = doc.root.cloneNode(true) as Element;
    for (const c of Array.from(root.childNodes)) {
        if (c.nodeType !== 1) {
            root.removeChild(c);
            continue;
        }
        const el = c as Element;
        const keep = el.localName === "defs" || (el.localName === "g" && el.hasAttribute("lcd-funcDef")) || el.getAttribute("lcdParts") === "mulShadow";
        if (!keep) root.removeChild(el);
    }
    const vb = tabViewBox(doc, { kind: "func", defId }, area);
    root.setAttribute("viewBox", formatViewBox(vb));
    const xml = root.ownerDocument;
    const mk = (tag: string, attrs: Record<string, string>) => {
        const e = xml.createElementNS(SVG_NS, tag);
        for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
        return e;
    };
    const box = { x: String(area.x), y: String(area.y), width: String(area.width), height: String(area.height) };
    const call = mk("rect", { "lcd-funcCall": name, ...box });
    if (passed.length === 0) {
        root.appendChild(call);
    } else {
        const arrange = mk("g", { lcdParts: "arrange", "data-svgte-preview": "1" });
        arrange.appendChild(mk("rect", { lcdParts: "arrangeArea", ...box }));
        let parent = arrange;
        for (const a of passed) {
            const g = mk("g", { lcdParts: "group", "lcd-arg": `${a.name}:${PREVIEW_ARGS_KEY}.${a.name}` });
            g.appendChild(mk("rect", { lcdParts: "groupArea", ...box }));
            parent.appendChild(g);
            parent = g;
        }
        parent.appendChild(call);
        root.appendChild(arrange);
    }
    return {
        ok: true,
        svgText: serializeNode(root),
        drawParams,
        viewBox: formatViewBox(vb),
        args,
        missing: args.filter((a) => a.state !== "ok").map((a) => a.name),
        wrapped: passed.length > 0,
    };
}

/** プレビュー欄に出す、試験値の無い引数の知らせ（無ければ null） */
export function funcPreviewNotice(r: FuncPreviewResult): string | null {
    if (!r.ok) return r.message;
    if (r.missing.length === 0) return null;
    const parts = r.args
        .filter((a) => a.state !== "ok")
        .map((a) => (a.state === "noSample" ? `$${a.name}（試験値なし）` : `$${a.name}（${a.path} が変数リストに無い）`));
    return `引数の値が無いので未定義として描いています: ${parts.join("、")}`;
}
