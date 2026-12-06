// ============================================================
// 文書全体の確認（spec.md §8.2）。
// 文書を上から辿り、要素ごとに「実効の親・祖先」「arrange・slot の中か」「有効な $引数」を求めて、
// 属性ごとの確認（attrChecks.ts）と、置き場所・参照・関数の確認を行う。
//
// 関数の中身は、エンジンでは呼び出した場所に展開される（survey A §3.2）。そのため:
// - 本体を先に辿り、関数ごとに「最初の呼び出し」の文脈（親・祖先・$引数）を記録する。
// - 関数の中身は、その文脈で1回だけ確かめる（呼び出しが無い関数は「呼び出し元が不明」として確かめる）。
// - 関数の中で宣言されていない $引数 は「呼び出し側で渡す引数」とし、関数の中では警告しない。
//   呼び出し側で、関数が必要とする引数が lcd-arg で渡されているかを確かめる（func-arg-missing）。
// ============================================================
import { classifyWithParent } from "../model/classify";
import type { SvgDocument } from "../model/document";
import { getPlacement, getPlacementRule } from "../schema/index";
import type { KindId } from "../schema/types";
import { checkAttribute, checkElementAttrs, type Env } from "./attrChecks";
import { detectCycles } from "./funcCycles";
import { buildFuncIndex, lcdArgNameOf, type FuncIndex } from "./funcIndex";
import { makeIssue } from "./codes";
import { resolveArgToken, resolveDrawParam } from "./path";
import type { ArgBinding, ElementScope, Issue, ValidateOptions } from "./types";
import { COLOR_LITERAL_RE } from "./values";

/** 要素の位置の文脈（関数の中身は呼び出し側の値で置き換えたもの） */
export interface Ctx {
    /** 実効の親要素（呼び出し元の分からない関数の一番上の要素では null） */
    parentEl: Element | null;
    /** 実効の親の種類（ルートは null。呼び出し元の分からない関数の一番上は "funcDef"） */
    parentKind: KindId | null;
    /** 実効の祖先の種類（近い順。親を含む。呼び出し元の分からない関数の中は末尾が "funcDef"） */
    ancestorKinds: readonly KindId[];
    /** 祖先に arrange / slot があるか（null は不明） */
    inContainer: boolean | null;
    /** この要素の親の位置で有効な $引数（自分の lcd-arg は含まない） */
    args: ReadonlyMap<string, ArgBinding>;
    /** 親 arrange の宣言（lcd-arg="名前, 名前"）で配列になったもの（親が arrange のときだけ） */
    parentArgMap: ReadonlyMap<string, unknown> | null;
    /** 関数定義の中なら関数名 */
    funcName: string | null;
    /**
     * 関数の中身の一番上の要素のとき、その呼び出しの要素（呼び出し側の属性がこの要素にコピーされる）。
     * それ以外は null。
     */
    callEl: Element | null;
}

/** 要素ごとの解析結果 */
export interface ElemInfo {
    el: Element;
    id: string;
    /** 種類（model の classify と同じ。関数の中身も定義の中での種類） */
    kind: KindId;
    ctx: Ctx;
    /** 自分の lcd-arg まで含めた $引数（lcd-arg の右側以外の属性はこれで解決する） */
    scope: ReadonlyMap<string, ArgBinding>;
}

/** 正規化した入力 */
export interface Options {
    drawParams: unknown;
    /** 変数リストがある */
    hasVars: boolean;
    iconList: Readonly<Record<string, unknown>> | null;
    presetKeys: ReadonlySet<string> | null;
    funcArgSamples: NonNullable<ValidateOptions["funcArgSamples"]> | null;
}

/** 文書の索引（属性の確認から参照する） */
export interface DocIndex {
    /** id 属性 → 要素（文書順） */
    ids: Map<string, Element[]>;
    /** 乗算影（mulShadow）の shadowId */
    shadowNames: Set<string>;
    funcs: FuncIndex;
}

/** 文書の解析結果（validateAttr / evaluateAttr で使い回せる） */
export interface DocumentAnalysis {
    /** 確認結果（要素の文書順） */
    readonly issues: Issue[];
    /** 変数リストがある */
    readonly hasVars: boolean;
    /** 要素の位置の $引数 などを返す（文書に無い要素なら null） */
    scopeOf(elementId: string): ElementScope | null;
    /** @internal 属性の確認に使う情報 */
    readonly internal: { doc: SvgDocument; opts: Options; index: DocIndex; infos: Map<Element, ElemInfo>; version: number };
}

/** 入力を正規化する */
export function normalizeOptions(o: ValidateOptions = {}): Options {
    const hasVars = o.drawParams !== undefined && o.drawParams !== null;
    return {
        drawParams: hasVars ? o.drawParams : undefined,
        hasVars,
        iconList: o.iconList ?? null,
        presetKeys: o.presetKeys ? new Set(o.presetKeys) : null,
        funcArgSamples: o.funcArgSamples ?? null,
    };
}

/** 文書の索引を作る */
function buildDocIndex(root: Element): DocIndex {
    const ids = new Map<string, Element[]>();
    const shadowNames = new Set<string>();
    const walk = (el: Element) => {
        const id = el.getAttribute("id");
        if (id !== null && id !== "") {
            const list = ids.get(id) ?? [];
            list.push(el);
            ids.set(id, list);
        }
        if (el.getAttribute("lcdParts") === "mulShadow") {
            const n = el.getAttribute("shadowId");
            if (n) shadowNames.add(n);
        }
        for (const c of Array.from(el.children)) walk(c);
    };
    walk(root);
    return { ids, shadowNames, funcs: buildFuncIndex(root) };
}

/** lcd-color の値を変数リストだけで解決する（ArrangeObj の group の複製の判定と同じく引数は使わない） */
function resolveLcdColorNoArgs(attr: string, drawParams: unknown): unknown {
    const t = attr.trim();
    if (COLOR_LITERAL_RE.test(t)) return t;
    if (t.startsWith("$")) return undefined;
    return resolveDrawParam(t, drawParams);
}

/**
 * lcd-arg（名前:パス）がこの位置で複製として処理されるか。
 * arrange・slot の子、または arrange・slot の中の group の子のとき（ArrangeObj / SlotObj の _buildContainerChildren）。
 */
export function lcdArgEffective(ctx: Ctx): boolean {
    if (ctx.inContainer === false) return false;
    if (ctx.parentKind === "funcDef") return true; // 呼び出し元が分からない関数の一番上: 処理されるものとみなす
    return ctx.parentKind === "arrange" || ctx.parentKind === "slot" || ctx.parentKind === "group";
}

/**
 * lcd-arg の右側（配列のパス）を、エンジンと同じ順で解決する:
 * 親 arrange の宣言 → $引数（親の位置の引数） → 変数リスト。
 * @returns known=false は値が分からない（変数リストが無い・引数の値が不明）
 */
export function resolveLcdArgPath(
    path: string,
    ctx: Ctx,
    opts: Options,
): { known: boolean; value: unknown; argName?: string; binding?: ArgBinding } {
    if (ctx.parentArgMap && ctx.parentArgMap.has(path)) return { known: true, value: ctx.parentArgMap.get(path) };
    if (path.startsWith("$")) {
        const name = path.slice(1).split(/[.[\]]/)[0];
        const b = ctx.args.get(name);
        if (!b) return { known: ctx.funcName === null, value: undefined, argName: name };
        // 値が分からない・配列でなく未定義になる引数は、値を辿らない（宣言側で確かめる）
        if (!b.known || b.broken) return { known: false, value: undefined, argName: name, binding: b };
        return { known: true, value: resolveArgToken(path, { [name]: b.sample }), argName: name, binding: b };
    }
    if (!opts.hasVars) return { known: false, value: undefined };
    return { known: true, value: resolveDrawParam(path, opts.drawParams) };
}

/** 要素自身の lcd-arg による $引数 の束縛を作る（処理されない場所・無効な書き方なら null） */
function bindOwnArg(el: Element, kind: KindId, ctx: Ctx, opts: Options, id: string): ArgBinding | null {
    const v = el.getAttribute("lcd-arg");
    if (!v || !v.includes(":") || !lcdArgEffective(ctx)) return null;
    const name = lcdArgNameOf(el);
    if (!name) return null;
    // arrange・slot の中の group で lcd-color が配列かつ groupArea があると、色の複製が優先され lcd-arg は無視される
    if (kind === "group" && ctx.inContainer === true && opts.hasVars) {
        const color = el.getAttribute("lcd-color");
        const hasArea = Array.from(el.children).some((c) => c.getAttribute("lcdParts") === "groupArea");
        if (color && hasArea && Array.isArray(resolveLcdColorNoArgs(color, opts.drawParams))) return null;
    }
    const path = v.slice(v.indexOf(":") + 1).trim();
    const r = resolveLcdArgPath(path, ctx, opts);
    if (!r.known) return { name, origin: "lcdArg", declaredBy: id, path, known: false, sample: undefined };
    if (!Array.isArray(r.value)) {
        // 配列でなければ複製せず、$名前 は未定義になる（宣言側で警告する）
        return { name, origin: "lcdArg", declaredBy: id, path, known: true, sample: undefined, broken: true };
    }
    if (r.value.length === 0) return { name, origin: "lcdArg", declaredBy: id, path, known: false, sample: undefined };
    // 値の例は配列の最初の要素（型と存在の確認に使う）
    return { name, origin: "lcdArg", declaredBy: id, path, known: true, sample: r.value[0] };
}

/** arrange 自身の lcd-arg（名前, 名前）の宣言の表（配列になったものだけ。ArrangeObj.js:40-48） */
function arrangeDeclMap(el: Element, opts: Options): Map<string, unknown> | null {
    const v = el.getAttribute("lcd-arg");
    if (!v || !opts.hasVars) return null;
    const map = new Map<string, unknown>();
    for (const name of v.split(",").map((s) => s.trim())) {
        const val = resolveDrawParam(name, opts.drawParams);
        if (Array.isArray(val)) map.set(name, val);
    }
    return map.size ? map : null;
}

/** 関数の引数の試験値を束縛にする */
function sampleBindings(funcName: string, opts: Options): ArgBinding[] {
    const samples = opts.funcArgSamples?.[funcName];
    if (!samples) return [];
    return Object.entries(samples).map(([name, path]) => {
        const value = opts.hasVars ? resolveDrawParam(path, opts.drawParams) : undefined;
        return { name, origin: "sample" as const, declaredBy: null, path, known: opts.hasVars, sample: value };
    });
}

/**
 * 文書を解析し、確認結果と要素ごとの文脈を返す。
 * 画面側は doc.version が変わったときだけ作り直し、validateAttr / evaluateAttr に渡して使い回せる。
 */
export function analyzeDocument(doc: SvgDocument, options: ValidateOptions = {}): DocumentAnalysis {
    const opts = normalizeOptions(options);
    const root = doc.root;
    const index = buildDocIndex(root);
    const infos = new Map<Element, ElemInfo>();
    const issues: Issue[] = [];
    const env: Env = { doc, opts, index, infos };

    // 関数ごとの最初の呼び出しの文脈（呼び出し側の $引数 を含む）
    const callCtxs = new Map<string, Ctx>();
    const queue: string[] = [];

    const walk = (el: Element, kind: KindId, ctx: Ctx) => {
        const id = doc.idOf(el);
        const own = bindOwnArg(el, kind, ctx, opts, id);
        let scope: ReadonlyMap<string, ArgBinding> = ctx.args;
        if (own) {
            const m = new Map(ctx.args);
            m.set(own.name, own);
            scope = m;
        }
        const info: ElemInfo = { el, id, kind, ctx, scope };
        infos.set(el, info);
        issues.push(...checkElement(env, info));

        // 関数の呼び出し: 呼ばれる関数の中身の文脈を記録する（最初の呼び出しだけ）
        if (kind === "funcCall") {
            const name = el.getAttribute("lcd-funcCall") ?? "";
            if (index.funcs.registered.has(name) && !callCtxs.has(name)) {
                callCtxs.set(name, { ...ctx, args: scope, funcName: name, callEl: el });
                queue.push(name);
            }
            return; // 呼び出しの中身はエンジンに読まれない
        }
        if (kind === "funcDef") return; // 関数の中身は後で（呼び出しの文脈で）辿る

        const childCtx: Ctx = {
            parentEl: el,
            parentKind: kind,
            ancestorKinds: [kind, ...ctx.ancestorKinds],
            inContainer: kind === "arrange" || kind === "slot" ? true : ctx.inContainer,
            args: scope,
            parentArgMap: kind === "arrange" ? arrangeDeclMap(el, opts) : null,
            funcName: ctx.funcName,
            callEl: null,
        };
        for (const c of Array.from(el.children)) walk(c, classifyWithParent(c, kind), childCtx);
    };

    // 関数の中身を辿る（funcArea は定義の直下として、中身は呼び出しの文脈で）
    const analyzed = new Set<Element>();
    const walkFunc = (def: Element, name: string, callCtx: Ctx | null) => {
        if (analyzed.has(def)) return;
        analyzed.add(def);
        const args = new Map(callCtx ? callCtx.args : []);
        for (const b of sampleBindings(name, opts)) args.set(b.name, b);
        const contentCtx: Ctx = callCtx
            ? { ...callCtx, args, funcName: name }
            : {
                  parentEl: null,
                  parentKind: "funcDef",
                  ancestorKinds: ["funcDef"],
                  inContainer: null,
                  args,
                  parentArgMap: null,
                  funcName: name,
                  callEl: null,
              };
        const areaCtx: Ctx = {
            parentEl: def,
            parentKind: "funcDef",
            ancestorKinds: ["funcDef", "root"],
            inContainer: false,
            args: new Map(),
            parentArgMap: null,
            funcName: name,
            callEl: null,
        };
        for (const c of Array.from(def.children)) {
            const kind = classifyWithParent(c, "funcDef");
            walk(c, kind, c.getAttribute("lcdParts") === "funcArea" ? areaCtx : contentCtx);
        }
    };

    // 1. 本体（ルートから。関数定義の中身は飛ばす）
    walk(root, "root", {
        parentEl: null,
        parentKind: null,
        ancestorKinds: [],
        inContainer: false,
        args: new Map(),
        parentArgMap: null,
        funcName: null,
        callEl: null,
    });
    // 2. 呼び出された関数（呼び出しの文脈で。中の呼び出しで新たに記録された関数も続けて）
    while (queue.length) {
        const name = queue.shift()!;
        const entry = index.funcs.registered.get(name)!;
        walkFunc(entry.def, name, callCtxs.get(name)!);
    }
    // 3. 呼び出されていない関数・使われない定義（同じ名前の前の定義、funcArea の無い定義）
    for (const [name, defs] of Array.from(index.funcs.allDefs)) for (const def of defs) walkFunc(def, name, null);

    // 4. 関数の循環・展開の順、同じ名前の定義
    issues.push(...detectCycles(doc, index));
    for (const [name, defs] of Array.from(index.funcs.allDefs)) {
        const used = index.funcs.registered.get(name)?.def;
        for (const def of defs) {
            if (defs.length < 2 || def === used) continue;
            issues.push(
                makeIssue(
                    doc.idOf(def),
                    "ref-func-duplicate",
                    `関数「${name}」の定義が${defs.length}個ある。エンジンは funcArea のある後の定義を使うので、この定義は使われない。名前を変えるか削除する。`,
                    { attr: "lcd-funcDef" },
                ),
            );
        }
    }

    // 5. id の重複（2つ目以降に出す）
    for (const [idAttr, els] of Array.from(index.ids)) {
        if (els.length < 2) continue;
        for (const el of els.slice(1)) {
            issues.push(
                makeIssue(
                    doc.idOf(el),
                    "ref-id-duplicate",
                    `id「${idAttr}」が${els.length}個ある。url(#${idAttr}) などの参照がどれを指すか曖昧になる（ヘッダーとボディの defs の結合では後の方が捨てられる）。別の id にする。`,
                    { attr: "id" },
                ),
            );
        }
    }

    // 変数リストが無いときは、その旨を1件だけ知らせる
    if (!opts.hasVars) {
        issues.unshift(
            makeIssue(
                doc.rootId,
                "vars-not-loaded",
                "変数リストが読み込まれていないので、変数が変数リストにあるかは確かめていない（構文・置き場所・参照だけを確かめた）。変数リストを読み込むと、変数の有無とその場の評価も確かめる。",
            ),
        );
    }

    // 文書順に並べる（同じ要素の中は出した順）
    const order = new Map<string, number>();
    let n = 0;
    const number = (el: Element) => {
        order.set(doc.idOf(el), n++);
        for (const c of Array.from(el.children)) number(c);
    };
    number(root);
    const sorted = issues
        .map((iss, i) => ({ iss, i }))
        .sort((a, b) => (order.get(a.iss.elementId) ?? 0) - (order.get(b.iss.elementId) ?? 0) || a.i - b.i)
        .map((x) => x.iss);

    const byId = new Map<string, ElemInfo>();
    for (const info of Array.from(infos.values())) byId.set(info.id, info);
    return {
        issues: sorted,
        hasVars: opts.hasVars,
        scopeOf(elementId: string): ElementScope | null {
            const info = byId.get(elementId);
            if (!info) return null;
            return { args: Array.from(info.scope.values()), inContainer: info.ctx.inContainer, funcName: info.ctx.funcName };
        },
        internal: { doc, opts, index, infos, version: doc.version },
    };
}

// ------------------------------------------------------------
// 要素ごとの確認（置き場所・必須の子・属性）
// ------------------------------------------------------------

/** 要素の確認 */
function checkElement(env: Env, info: ElemInfo): Issue[] {
    const out: Issue[] = [];
    const { el, id, kind, ctx } = info;

    // 置き場所
    if (el.hasAttribute("lcd-funcDef") && kind !== "funcDef") {
        out.push(
            makeIssue(
                id,
                "place-funcdef-not-root",
                "lcd-funcDef は svg 直下の g に書いたときだけ関数定義になる。ここでは関数として登録されず、呼び出しも展開されない。関数定義は svg 直下へ移す。",
                { attr: "lcd-funcDef" },
            ),
        );
    } else if (ctx.parentKind !== null && kind !== "funcDef") {
        const p = getPlacement(ctx.parentKind, kind, { insideContainer: ctx.inContainer === true });
        if (p.level !== "ok") {
            out.push(
                makeIssue(
                    id,
                    p.level === "no" ? "place-invalid" : "place-ignored",
                    `${p.reason}。${p.level === "no" ? "置ける場所へ移す。" : "描かせたいなら置き場所を変える。"}`,
                ),
            );
        }
    }

    // 必須の子（Area など）
    const rules = getPlacementRule(kind).required.filter(
        (r) => !r.whenParentKinds || (ctx.parentKind !== null && r.whenParentKinds.includes(ctx.parentKind)),
    );
    if (rules.length) {
        const childKinds = Array.from(el.children).map((c) => classifyWithParent(c, kind));
        for (const r of rules) {
            if (childKinds.includes(r.kind)) continue;
            out.push(
                makeIssue(
                    id,
                    r.severity === "error" ? "place-area-missing" : "place-area-missing-warn",
                    `${r.message}。直下に lcdParts="${r.kind}" の rect を追加する。`,
                ),
            );
        }
    }

    // 属性
    out.push(...checkElementAttrs(env, info));
    for (const a of Array.from(el.attributes)) out.push(...checkAttribute(env, info, a.name, a.value));
    return out;
}
