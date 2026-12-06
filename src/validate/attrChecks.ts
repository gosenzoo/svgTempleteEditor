// ============================================================
// 属性ごとの確認（spec.md §8.2 の 論理式 / 数式 / テンプレート / 変数パス / genfunc-params / data-style / 参照 / 値）。
// 文書全体の確認（analyze.ts）と、入力欄の確認（validateAttr）の両方から使う。
// ============================================================
import { classifyAttr, getAttrDefs, getGenfuncDef, getStyleKeyDefs, LCD_PARTS_TO_KIND, LCD_PARTS_TYPOS } from "../schema/index";
import type { AttrContext, AttrDef, JsonKeyDef, JsonValueType } from "../schema/types";
import type { DocIndex, ElemInfo, Options } from "./analyze";
import { lcdArgEffective, resolveLcdArgPath } from "./analyze";
import { makeIssue } from "./codes";
import { evaluateExpr, isLiteralIdent, type ExprMode } from "./expr";
import { argNameOf } from "./funcIndex";
import { checkPathSyntax, drawerResolveValue, expandKeys, joinKeys, kindOfValue, makeResolveValue, resolveDrawParam, tracePath } from "./path";
import { analyzeIconTemplate, analyzeTemplate, expandTemplate, splitIconText, type TemplateAnalysis } from "./template";
import type { ArgBinding, Issue } from "./types";
import { COLOR_LITERAL_RE, CSS_COLOR_NAMES, HEX_COLOR_RE, findJsonKeyRange, isPlainObject, parseJsonWithPosition } from "./values";
import type { SvgDocument } from "../model/document";

/** 確認の環境（文書・入力・索引・要素ごとの文脈） */
export interface Env {
    doc: SvgDocument;
    opts: Options;
    index: DocIndex;
    infos: Map<Element, ElemInfo>;
}

/** 呼び出し側の属性のうち、中身にコピーされないもの（Drawer.js:117） */
export const FUNC_CALL_SKIP_ATTRS: ReadonlySet<string> = new Set(["lcd-funcCall", "x", "y", "width", "height", "fill"]);

/** 定義表を引くための文脈（実効の親・祖先） */
export function schemaCtx(info: ElemInfo): AttrContext {
    return {
        tagName: info.el.localName,
        parentKind: info.ctx.parentKind,
        ancestorKinds: info.ctx.ancestorKinds,
    };
}

/** 呼び出し元の分からない関数の中か（親・祖先の条件が決まらない） */
function unknownCallSite(info: ElemInfo): boolean {
    return info.ctx.ancestorKinds.includes("funcDef");
}

/** arrange・slot の外の visible か（Drawer._resolveValue で解決される。survey A §5.3） */
export function isDrawerVisible(info: ElemInfo, attr: string): boolean {
    return attr === "visible" && info.ctx.inContainer === false;
}

/** $引数 の値の例をエンジンの args の形にする（値が分かるものだけ） */
export function argsRecord(scope: ReadonlyMap<string, ArgBinding>): Record<string, unknown> {
    const rec: Record<string, unknown> = {};
    for (const b of Array.from(scope.values())) if (b.known && !b.broken) rec[b.name] = b.sample;
    return rec;
}

// ------------------------------------------------------------
// 変数の参照の確認（論理式・数式・テンプレート・変数パスに共通）
// ------------------------------------------------------------

/** 参照の確認の指定 */
interface RefOpts {
    attr: string;
    range: [number, number];
    /** arrange・slot の外の visible（$引数 と [0] が解決できない） */
    drawerVisible?: boolean;
    /** 引数の書式（lcd-arg の右側は自分の宣言を含めない） */
    scope?: ReadonlyMap<string, ArgBinding>;
    /** 見つからないときのコード（genfunc-params は省かれる旨を言う） */
    missingCode?: "var-missing" | "genfunc-ref-omitted";
    /** 見つからないときの説明の補足 */
    missingNote?: string;
    /** 論理式・数式の識別子（true / false・数値はリテラルとして解決される） */
    expr?: boolean;
}

/** 変数の参照1件を確かめる */
export function checkVarRef(env: Env, info: ElemInfo, rawPath: string, o: RefOpts): Issue[] {
    const out: Issue[] = [];
    const path = rawPath.trim();
    const scope = o.scope ?? info.scope;
    const push = (code: Parameters<typeof makeIssue>[1], message: string) =>
        out.push(makeIssue(info.id, code, message, { attr: o.attr, range: o.range }));
    if (path === "" || (o.expr && isLiteralIdent(path))) return out;

    const syntax = checkPathSyntax(path);
    if (syntax) push("var-path-syntax", syntax.message);

    if (path.startsWith("$")) {
        const name = argNameOf(path);
        if (o.drawerVisible) {
            push(
                "arg-undeclared",
                `arrange・slot の外の visible では $引数（${path}）は解決できない（常に未定義）。isDraw に書くか、要素を arrange・slot の中に置く。`,
            );
            return out;
        }
        const b = scope.get(name);
        if (!b) {
            // 関数の中の未宣言の $引数 は呼び出し側で渡すもの（呼び出し側で確かめる）
            if (info.ctx.funcName !== null) return out;
            push(
                "arg-undeclared",
                info.ctx.inContainer
                    ? `$${name} はこの場所で宣言されていない（常に未定義）。祖先の arrange・slot の子に lcd-arg="${name}:配列のパス" を書いて宣言する。`
                    : `$${name} は arrange・slot の外では使えない（常に未定義）。arrange・slot の子に lcd-arg="${name}:配列のパス" を書き、その中で使う。`,
            );
            return out;
        }
        if (!b.known || b.broken) return out;
        const keys = expandKeys(path.slice(1)).slice(1);
        const t = tracePath(b.sample, keys);
        if (!t.found && keys.length > 0) {
            const reached = joinKeys(keys.slice(0, t.missingAt), `$${name}`);
            push(
                "arg-key-missing",
                `$${name}（${b.origin === "sample" ? `試験値 ${b.path}` : `${b.path} の最初の要素`}）に「${keys[t.missingAt]}」が無い（${reached} まではある）。キーの名前を確かめる。`,
            );
        }
        return out;
    }

    if (o.drawerVisible && path.includes("[")) {
        push(
            "expr-visible-bracket",
            `arrange・slot の外の visible ではブラケット記法（${path}）が解決できない（常に未定義）。ドット記法で書けるなら a.0 のように書くか、isDraw に書く。`,
        );
        return out;
    }
    if (!env.opts.hasVars) return out;
    const keys = expandKeys(path);
    const t = tracePath(env.opts.drawParams, keys);
    if (!t.found) {
        const reached = t.missingAt > 0 ? `（${joinKeys(keys.slice(0, t.missingAt))} まではある）` : "";
        push(
            o.missingCode ?? "var-missing",
            `変数リストに「${path}」が無い${reached}。${o.missingNote ?? "名前を確かめる（別の変数リストでは有効な場合もある）。"}`,
        );
    }
    return out;
}

/** 参照の値が分かるか（評価できるか）: 変数リストがあり、$引数 の値の例が分かる */
export function refKnown(env: Env, info: ElemInfo, path: string, scope: ReadonlyMap<string, ArgBinding> = info.scope): boolean {
    const p = path.trim();
    if (p === "" || isLiteralIdent(p)) return true;
    if (p.startsWith("$")) {
        const b = scope.get(argNameOf(p));
        if (!b) return info.ctx.funcName === null; // 宣言の無い引数はエンジンでは未定義（関数の中なら不明）
        return b.broken === true || b.known;
    }
    return env.opts.hasVars;
}

// ------------------------------------------------------------
// 属性ごとの確認
// ------------------------------------------------------------

/** 要素単位の属性の確認（必須の属性・lcd-arg と lcd-color の複製の優先） */
export function checkElementAttrs(env: Env, info: ElemInfo): Issue[] {
    const out: Issue[] = [];
    const { el, id, kind } = info;
    if (kind === "inner" || kind === "underlay" || kind === "defsItem" || kind === "defs" || kind === "root") return out;
    for (const def of getAttrDefs(kind, schemaCtx(info), { includeDead: false })) {
        if (!def.required) continue;
        out.push(...checkRequired(env, info, def, el.getAttribute(def.name)));
    }
    // arrange・slot の中の group: lcd-color が配列で groupArea があると、色の複製が優先され lcd-arg は無視される
    const lcdArg = el.getAttribute("lcd-arg");
    const color = el.getAttribute("lcd-color");
    if (kind === "group" && lcdArg && lcdArg.includes(":") && color && info.ctx.inContainer === true && env.opts.hasVars) {
        const t = color.trim();
        const val = COLOR_LITERAL_RE.test(t) || t.startsWith("$") ? undefined : resolveDrawParam(t, env.opts.drawParams);
        const hasArea = Array.from(el.children).some((c) => c.getAttribute("lcdParts") === "groupArea");
        if (Array.isArray(val) && hasArea) {
            out.push(
                makeIssue(
                    id,
                    "lcdarg-ignored-by-color",
                    `lcd-color（${t}）が配列で groupArea があるので、色ごとの複製が優先され、lcd-arg は無視される。どちらか一方にする。`,
                    { attr: "lcd-arg" },
                ),
            );
        }
    }
    return out;
}

/** 必須の属性の確認（value が null なら無い） */
function checkRequired(env: Env, info: ElemInfo, def: AttrDef, value: string | null): Issue[] {
    const { el, id, kind } = info;
    if (!def.required) return [];
    if (def.required !== true) {
        // 条件付き（縦書きの spacing など）
        if (el.getAttribute(def.required.whenAttr) !== def.required.equals || value !== null) return [];
        return [
            makeIssue(
                id,
                "attr-required",
                `${def.required.whenAttr}="${def.required.equals}" のときは ${def.name}（${def.label}）が必要。${def.defaultNote ?? def.description}`,
                { attr: def.name },
            ),
        ];
    }
    if (value !== null) return [];
    // 関数の中身の一番上の要素は、呼び出し側の属性がコピーされる
    if (info.ctx.callEl && info.ctx.callEl.hasAttribute(def.name) && !FUNC_CALL_SKIP_ATTRS.has(def.name)) return [];
    // 親・祖先の条件で決まる属性は、呼び出し元の分からない関数の中では確かめない
    if ((def.parentKinds || def.ancestorKinds) && unknownCallSite(info)) return [];
    // 呼び出しの slotPoint は、関数の中身の一番上の要素に書いてあればよい
    if (kind === "funcCall" && def.name !== "lcd-funcCall") {
        const entry = env.index.funcs.registered.get(el.getAttribute("lcd-funcCall") ?? "");
        if (!entry) return [];
        if (entry.content.length > 0 && entry.content.every((c) => c.hasAttribute(def.name))) return [];
    }
    const msg =
        def.name === "slotPoint"
            ? "slot の子に slotPoint が無いので、この要素は作られない（描かれない）。0 から始まるスロットの番号か auto を書く。"
            : `必須の属性 ${def.name}（${def.label}）が無い。${def.caution ?? def.description}`;
    return [makeIssue(id, "attr-required", msg, { attr: def.name })];
}

/** 属性1件の確認（文書の値でも、入力途中の値でもよい） */
export function checkAttribute(env: Env, info: ElemInfo, name: string, value: string): Issue[] {
    const out: Issue[] = [];
    const { id, kind } = info;
    const ctx = schemaCtx(info);

    // 参照（url(#id) / href="#id"）はどの属性でも確かめる
    out.push(...checkUrlRefs(env, info, name, value));

    // lcdParts の値（未知の値の要素は種類が決まらないので、分類より先に見る）
    if (name === "lcdParts") return [...out, ...checkLcdParts(info, value)];

    const c = classifyAttr(kind, name, ctx);
    if (c.class === "dead") {
        const d = c.def;
        out.push(
            d.correctName && d.deadReason === "typo"
                ? makeIssue(id, "attr-typo", `${name} は ${d.correctName} の表記ゆれで、エンジンに読まれない。${d.correctName} と書く。`, { attr: name })
                : makeIssue(
                      id,
                      "attr-dead",
                      // 段階6: 説明が既に「効かない」「読まれない」と言っているときは、頭に「ここでは効かない。」を重ねない（文の重複を避ける）
                      `${/効かない|読まれない/.test(d.description) ? `${name}: ` : `${name} はここでは効かない。`}${d.conditionNote ? `${d.conditionNote}。` : ""}${d.description}${d.correctName ? `（${d.correctName} のつもりなら ${d.correctName} と書く）` : ""}`,
                      { attr: name },
                  ),
        );
        return out;
    }
    if (c.class === "unknown") {
        if (kind !== "inner" && kind !== "underlay" && kind !== "defsItem") {
            out.push(makeIssue(id, "attr-unknown", `${name} は定義表に無い属性（エンジンは読まないが、保存では保たれる）。名前を確かめる。`, { attr: name }));
        }
        return out;
    }
    if (c.class === "standard") return out;
    const def = c.def;

    // 呼び出し側の属性が中身の一番上の要素の属性を上書きする
    if (kind === "funcCall" && !FUNC_CALL_SKIP_ATTRS.has(name)) out.push(...checkCallOverride(env, info, name, value));

    if (name === "lcd-funcCall") return [...out, ...checkFuncCall(env, info, value)];
    if (name === "genfunc") return [...out, ...checkGenfuncName(info, value)];
    if (name === "shadowId" && def.ref === "shadowId") return [...out, ...checkShadowId(env, info, value)];
    if (name === "data-style") return [...out, ...checkDataStyle(info, value)];

    switch (def.format) {
        case "boolExpr":
            out.push(...checkExprAttr(env, info, name, value, "bool"));
            break;
        case "numExpr":
            out.push(...checkExprAttr(env, info, name, value, "num"));
            break;
        case "template":
            out.push(...checkTemplateAttr(env, info, name, value));
            break;
        case "varPath":
            if (name === "lcd-arg") out.push(...checkLcdArg(env, info, value));
            else out.push(...checkColor(env, info, name, value));
            break;
        case "jsonRef":
            out.push(...checkGenfuncParams(env, info, name, value));
            break;
        default:
            out.push(...checkFixedValue(info, def, value));
    }
    return out;
}

/** 値の確認（固定値: 選択肢・数値・真偽） */
function checkFixedValue(info: ElemInfo, def: AttrDef, value: string): Issue[] {
    if (def.standard || def.status !== "active") return [];
    const t = def.type;
    const push = (code: Parameters<typeof makeIssue>[1], message: string) => [makeIssue(info.id, code, message, { attr: def.name })];
    if (t.kind === "enum") {
        if (t.options.some((o) => o.value === value)) return [];
        const opts = t.options.map((o) => `${o.value}（${o.label}）`).join(" / ");
        return push("value-enum", `「${value}」は ${def.name} の選択肢に無い。${t.otherwise ? `${t.otherwise}。` : ""}選べる値: ${opts}。`);
    }
    if (t.kind === "number") {
        const n = parseFloat(value);
        if (isNaN(n)) return push("value-number", `${def.name} の「${value}」は数値として読めない（エンジンは NaN か初期値として扱う）。数値を書く。`);
        return [];
    }
    if (t.kind === "boolean") {
        if (value === "true" || value === "false") return [];
        return push("value-boolean", `${def.name} は "true" と書いたときだけ真になる（「${value}」は偽として扱われる）。true か false を書く。`);
    }
    return [];
}

/** lcdParts の値 */
function checkLcdParts(info: ElemInfo, value: string): Issue[] {
    if (value === "static" || LCD_PARTS_TO_KIND[value]) return [];
    const typo = LCD_PARTS_TYPOS[value];
    return [
        makeIssue(
            info.id,
            "value-lcdparts",
            typo
                ? `lcdParts="${value}" は古い名前で、エンジンは描かない。"${typo}" と書く。`
                : `lcdParts="${value}" はエンジンが知らない種類で、この要素と中身は描かれない。種類の名前を確かめる。`,
            { attr: "lcdParts" },
        ),
    ];
}

// ------------------------------------------------------------
// 論理式・数式
// ------------------------------------------------------------

/** 論理式・数式の確認 */
function checkExprAttr(env: Env, info: ElemInfo, name: string, value: string, mode: ExprMode): Issue[] {
    const out: Issue[] = [];
    if (mode === "num" && name === "slotPoint" && value.trim() === "auto") return out;
    const drawerVisible = isDrawerVisible(info, name);
    const scope = info.scope;
    const args = argsRecord(scope);
    const resolver = drawerVisible ? drawerResolveValue(env.opts.drawParams) : makeResolveValue(env.opts.drawParams, args);
    const r = evaluateExpr(value, mode, resolver);
    for (const p of r.problems) {
        out.push(makeIssue(info.id, p.code, p.message, { attr: name, range: [p.start, p.end] }));
    }
    for (const ref of r.refs) {
        if (ref.ignored) continue;
        out.push(...checkVarRef(env, info, ref.path, { attr: name, range: [ref.start, ref.end], drawerVisible, expr: true }));
    }
    // 数式の結果（値が分かるときだけ）
    if (mode === "num" && !r.hasError && r.refs.every((ref) => ref.ignored || refKnown(env, info, ref.path))) {
        const v = r.value as number;
        if (isNaN(v)) {
            out.push(
                makeIssue(
                    info.id,
                    "num-nan",
                    name === "slotNum"
                        ? "slotNum の結果が数値にならない（NaN）。エンジンは 1 として扱う。変数の値が数値か確かめる。"
                        : "slotPoint の結果が数値にならない（NaN）。この要素は描かれない。変数の値が数値か確かめる。",
                    { attr: name },
                ),
            );
        } else if (name === "slotNum" && Math.round(v) <= 0) {
            out.push(makeIssue(info.id, "num-slot-range", `slotNum の結果が ${Math.round(v)}（0 以下）。エンジンは 1 として扱う。`, { attr: name }));
        } else if (name === "slotPoint") {
            const n = parentSlotNum(env, info);
            const p = Math.round(v);
            if (n !== null && (p < 0 || p >= n)) {
                out.push(
                    makeIssue(
                        info.id,
                        "num-slot-range",
                        `slotPoint の結果 ${p} が親の slot のスロットの範囲（0〜${n - 1}）の外なので、この要素は描かれない。`,
                        { attr: name },
                    ),
                );
            }
        }
    }
    return out;
}

/** 親の slot の slotNum の値（分からなければ null） */
function parentSlotNum(env: Env, info: ElemInfo): number | null {
    const parent = info.ctx.parentEl;
    if (!parent || info.ctx.parentKind !== "slot") return null;
    const pinfo = env.infos.get(parent);
    const attr = parent.getAttribute("slotNum");
    if (attr === null) return 1;
    if (!pinfo) return null;
    const r = evaluateExpr(attr, "num", makeResolveValue(env.opts.drawParams, argsRecord(pinfo.scope)));
    if (r.hasError || !r.refs.every((ref) => ref.ignored || refKnown(env, pinfo, ref.path))) return null;
    const n = Math.round(r.value as number);
    return !isNaN(n) && n > 0 ? n : 1;
}

// ------------------------------------------------------------
// テンプレート
// ------------------------------------------------------------

/** テンプレートを展開できるか（すべての参照の値が分かるか） */
export function templateKnown(env: Env, info: ElemInfo, tpl: TemplateAnalysis): boolean {
    return tpl.refs.every((r) => refKnown(env, info, r.path));
}

/** テンプレートの確認（lcdText・numbering の各属性） */
function checkTemplateAttr(env: Env, info: ElemInfo, name: string, value: string): Issue[] {
    const out: Issue[] = [];
    const tpl = analyzeTemplate(value);
    for (const p of tpl.problems) out.push(makeIssue(info.id, p.code, p.message, { attr: name, range: [p.start, p.end] }));
    for (const r of tpl.refs) out.push(...checkVarRef(env, info, r.path, { attr: name, range: [r.start, r.end] }));
    const known = templateKnown(env, info, tpl);
    const expanded = known ? expandTemplate(value, env.opts.drawParams, argsRecord(info.scope)) : null;
    const push = (code: Parameters<typeof makeIssue>[1], message: string, range?: [number, number]) =>
        out.push(makeIssue(info.id, code, message, range ? { attr: name, range } : { attr: name }));

    if (name === "lcdText") {
        out.push(...checkIconText(env, info, name, value, tpl, expanded));
    } else if (name === "symbolText" || name === "numberText") {
        // 「:」を含むと NumIconDrawer が例外を出す（C 不明点14）
        const lit = tpl.literals.find((l) => l.text.includes(":"));
        if (lit) {
            const at = lit.start + lit.text.indexOf(":");
            push("numbering-colon", `${name} に「:」があるとエンジンが例外を出し、描画が止まる。「:」を使わない。`, [at, at + 1]);
        } else if (expanded !== null && expanded.includes(":")) {
            push("numbering-colon-value", `変数の値を入れると ${name} が「${expanded}」になり、「:」でエンジンが例外を出す。値に「:」を含まない変数を使う。`);
        }
    } else if (name === "outlineWidth") {
        const v = expanded ?? (tpl.refs.length === 0 ? value : null);
        if (v !== null && v.trim() !== "" && isNaN(parseFloat(v))) {
            push("value-number-template", `outlineWidth が「${v}」で数値として読めないので、0（縁取りなし）として扱われる。数値を書く。`);
        }
    } else if (name === "lcd-numKey" && env.opts.presetKeys) {
        const v = expanded ?? (tpl.refs.length === 0 ? value : null);
        if (v !== null && v !== "" && !env.opts.presetKeys.has(v)) {
            push("ref-num-preset", `ナンバリングのプリセット「${v}」が無い（読み込まれていない）ので描かれない。public/iconPresets の N_*.svg のキーを書く。`);
        }
    }
    return out;
}

/** lcdText の文中アイコン（「:」区切り）の確認 */
function checkIconText(env: Env, info: ElemInfo, name: string, value: string, tpl: TemplateAnalysis, expanded: string | null): Issue[] {
    const out: Issue[] = [];
    const { el, kind } = info;
    // 縦書きの textBox は文中アイコンにならない
    if (kind === "textBox" && el.getAttribute("axis") === "vertical") return out;
    // text（複数行）は行ごとに分ける（「\n」2文字と改行）
    const lines: { text: string; start: number }[] = [];
    if (kind === "text") {
        const re = /\\n|\n/g;
        let last = 0;
        let m: RegExpExecArray | null;
        while ((m = re.exec(value)) !== null) {
            lines.push({ text: value.slice(last, m.index), start: last });
            last = m.index + m[0].length;
        }
        lines.push({ text: value.slice(last), start: last });
    } else lines.push({ text: value, start: 0 });

    const icons = env.opts.iconList;
    const reportedKeys = new Set<string>();
    let staticUnpaired = false;
    for (const line of lines) {
        const lineTpl = analyzeTemplate(line.text);
        const st = analyzeIconTemplate(line.text, lineTpl);
        if (st.literalColons % 2 === 1) {
            if (!st.hasRefs) {
                staticUnpaired = true;
                out.push(
                    makeIssue(
                        info.id,
                        "text-icon-unpaired",
                        `「:」が${st.literalColons}個（奇数）あるので、文中アイコンの書き方として読めず、何も描かれない。アイコンは「:キー:」のように「:」2つで囲む。普通のコロンは書けない（12:30 など）。`,
                        { attr: name, range: [line.start, line.start + line.text.length] },
                    ),
                );
            } else if (expanded === null) {
                out.push(
                    makeIssue(
                        info.id,
                        "text-icon-unpaired-value",
                        `文字の部分の「:」が${st.literalColons}個（奇数）。変数の値に「:」が奇数個入らないと、何も描かれない。アイコンは「:キー:」と「:」2つで囲む。`,
                        { attr: name, range: [line.start, line.start + line.text.length] },
                    ),
                );
            }
        }
        if (icons) {
            for (const k of st.keys) {
                if (k.key in icons || reportedKeys.has(k.key)) continue;
                reportedKeys.add(k.key);
                out.push(
                    makeIssue(
                        info.id,
                        "text-icon-unknown",
                        `アイコンのキー「${k.key}」がアイコン辞書に無いので、場所だけ取って何も描かれない。キーを確かめる。`,
                        { attr: name, range: [line.start + k.start, line.start + k.end] },
                    ),
                );
            }
        }
    }
    // 展開後の文字列で確かめる（変数の値が分かるとき）
    if (expanded !== null && tpl.refs.length > 0) {
        const expLines = kind === "text" ? expanded.replace(/\\n/g, "\n").split("\n") : [expanded];
        for (const ln of expLines) {
            const sp = splitIconText(ln);
            if (sp.mode === "icon" && !sp.paired && !staticUnpaired) {
                out.push(
                    makeIssue(
                        info.id,
                        "text-icon-unpaired-value",
                        `変数の値を入れると「${ln}」になり、「:」が${sp.colonCount}個（奇数）なので何も描かれない。変数の値か文字の部分の「:」を確かめる。`,
                        { attr: name },
                    ),
                );
            }
            if (icons && sp.mode === "icon" && sp.paired) {
                for (const k of sp.iconKeys) {
                    if (k in icons || reportedKeys.has(k)) continue;
                    reportedKeys.add(k);
                    out.push(
                        makeIssue(info.id, "text-icon-unknown", `変数の値に入っているアイコンのキー「${k}」がアイコン辞書に無いので、何も描かれない。`, {
                            attr: name,
                        }),
                    );
                }
            }
        }
    }
    return out;
}

// ------------------------------------------------------------
// 変数パス（lcd-color・lcd-arg）
// ------------------------------------------------------------

/** lcd-color の確認 */
function checkColor(env: Env, info: ElemInfo, name: string, value: string): Issue[] {
    const out: Issue[] = [];
    const t = value.trim();
    const offset = value.indexOf(t);
    const range: [number, number] = [offset, offset + t.length];
    const push = (code: Parameters<typeof makeIssue>[1], message: string) => out.push(makeIssue(info.id, code, message, { attr: name, range }));
    if (t === "") return out;
    if (t.includes("#{")) {
        push("color-template", `${name} には #{ } は使えない（「${t}」が色のリテラルとして扱われ、色が付かない）。変数のパスをそのまま書く（例 ${t.replace(/^#\{\s*|\s*\}$/g, "")}）。`);
        return out;
    }
    if (COLOR_LITERAL_RE.test(t)) {
        if (t.startsWith("#") && !HEX_COLOR_RE.test(t)) push("color-invalid", `色「${t}」の書き方が崩れている。#RGB・#RRGGBB・#RRGGBBAA のように書く。`);
        else if (/^(rgb|rgba|hsl|hsla)\(/i.test(t) && !t.endsWith(")")) push("color-invalid", `色「${t}」の閉じ括弧が無い。`);
        return out; // url( は checkUrlRefs で確かめる
    }
    // 色名は変数のパスとして扱われ、変数リストに無ければ色が付かない
    if (CSS_COLOR_NAMES.has(t.toLowerCase()) && !(env.opts.hasVars && resolveDrawParam(t, env.opts.drawParams) !== undefined)) {
        push("color-literal-name", `「${t}」は色名ではなく変数のパスとして扱われ、色が付かない。色は #ff0000 のように16進で書く。`);
        return out;
    }
    out.push(...checkVarRef(env, info, t, { attr: name, range }));
    // 値の型（文字列か、文字列の配列）
    if (refKnown(env, info, t) && (env.opts.hasVars || t.startsWith("$"))) {
        const v = t.startsWith("$") ? resolveArgOrUndefined(info, t) : resolveDrawParam(t, env.opts.drawParams);
        const k = kindOfValue(v);
        if (k !== "undefined" && k !== "string" && !(k === "array" && (v as unknown[]).every((x) => typeof x === "string"))) {
            push("var-type", `${name} の値（${t}）が色の文字列でない（${k}）。色の文字列か、色の文字列の配列を指す変数を書く。`);
        }
    }
    return out;
}

/** $引数 のパスを値の例で解決する（分からなければ undefined） */
function resolveArgOrUndefined(info: ElemInfo, path: string): unknown {
    const b = info.scope.get(argNameOf(path));
    if (!b || !b.known || b.broken) return undefined;
    let v: unknown = b.sample;
    for (const k of expandKeys(path.slice(1)).slice(1)) {
        if (v === null || v === undefined) return undefined;
        v = (v as Record<string, unknown>)[k];
    }
    return v;
}

/** lcd-arg の確認（子: 名前:パス、arrange 自身: 名前, 名前） */
function checkLcdArg(env: Env, info: ElemInfo, value: string): Issue[] {
    const out: Issue[] = [];
    const name = "lcd-arg";
    const push = (code: Parameters<typeof makeIssue>[1], message: string, range?: [number, number]) =>
        out.push(makeIssue(info.id, code, message, range ? { attr: name, range } : { attr: name }));
    const trimmed = value.trim();
    if (!value.includes(":")) {
        if (trimmed.startsWith("$")) {
            push("lcdarg-old-format", `lcd-arg="${trimmed}" は古い書式で、エンジンに無視される。「引数名:配列のパス」と書く（例 item:${trimmed}）。`);
            return out;
        }
        if (info.kind === "arrange") {
            // arrange 自身の宣言（名前, 名前）。実質的な効果はないが、パスの有無は確かめる
            let pos = 0;
            for (const part of value.split(",")) {
                const p = part.trim();
                const start = value.indexOf(p, pos);
                pos = start + p.length;
                if (p) out.push(...checkVarRef(env, info, p, { attr: name, range: [start, start + p.length] }));
            }
            return out;
        }
        push("lcdarg-no-colon", `lcd-arg にコロンが無いので無視される（複製されない）。「引数名:配列のパス」と書く。`);
        return out;
    }
    const colon = value.indexOf(":");
    const argName = value.slice(0, colon).trim();
    const right = value.slice(colon + 1).trim();
    const rightStart = value.indexOf(right, colon + 1);
    const rightRange: [number, number] = [rightStart, rightStart + right.length];
    if (argName === "") {
        push("lcdarg-bad-name", "lcd-arg の引数名（コロンの前）が空なので複製されない。「引数名:配列のパス」と書く。", [0, colon]);
        return out;
    }
    if (!/^[^.[\]\s$:()!=<>+\-*/#{}]+$/.test(argName)) {
        push(
            "lcdarg-bad-name",
            `引数名「${argName}」には . [ ] $ 空白や演算子を含めない（$${argName} として参照できない）。英数字の名前にする。`,
            [value.indexOf(argName), value.indexOf(argName) + argName.length],
        );
    }
    if (right === "") {
        push("lcdarg-bad-name", "lcd-arg の配列のパス（コロンの後）が空。", [colon, colon + 1]);
        return out;
    }
    if (right.includes("#{") || /[\s()!=<>+*]/.test(right)) {
        push("lcdarg-template", `lcd-arg の右側は変数のパスをそのまま書く（#{ } や式は書けない）。「${right}」を確かめる。`, rightRange);
        return out;
    }
    // 右側の参照（自分の宣言より外側の引数で解決する）
    const parentScope = info.ctx.args;
    if (!(info.ctx.parentArgMap && info.ctx.parentArgMap.has(right))) {
        out.push(...checkVarRef(env, info, right, { attr: name, range: rightRange, scope: parentScope }));
    }
    if (!lcdArgEffective(info.ctx)) return out; // 効かない場所（classifyAttr で dead として扱われる）
    const r = resolveLcdArgPath(right, info.ctx, env.opts);
    if (r.known && r.value !== undefined) {
        if (!Array.isArray(r.value)) {
            push(
                "lcdarg-not-array",
                `lcd-arg の右側（${right}）が配列でない（${kindOfValue(r.value)}）。複製されず1個だけ作られ、$${argName} は未定義になる。配列を指すパスを書く。`,
                rightRange,
            );
        } else if (r.value.length === 0) {
            push("lcdarg-empty-array", `lcd-arg の右側（${right}）が空の配列なので、この要素は0個になる（何も描かれない）。`, rightRange);
        }
    }
    return out;
}

// ------------------------------------------------------------
// genfunc / genfunc-params
// ------------------------------------------------------------

/** genfunc の名前 */
function checkGenfuncName(info: ElemInfo, value: string): Issue[] {
    if (getGenfuncDef(value)) return [];
    return [
        makeIssue(info.id, "genfunc-unknown", `genfunc「${value}」は無い。エンジンは警告を出して何も描かない。rail / platform / train のどれかを書く。`, {
            attr: "genfunc",
        }),
    ];
}

/** genfunc-params の確認 */
function checkGenfuncParams(env: Env, info: ElemInfo, name: string, value: string): Issue[] {
    const out: Issue[] = [];
    const push = (code: Parameters<typeof makeIssue>[1], message: string, key?: string, range?: [number, number] | null) => {
        const extra: { attr: string; key?: string; range?: [number, number] } = { attr: name };
        if (key !== undefined) extra.key = key;
        if (range) extra.range = range;
        out.push(makeIssue(info.id, code, message, extra));
    };
    const parsed = parseJsonWithPosition(value);
    if (!parsed.ok) {
        const at = parsed.position;
        push(
            "json-parse",
            `genfunc-params が JSON として読めないので、何も描かれない（${parsed.message}）。キーと文字列を "" で囲み、項目を , で区切る。`,
            undefined,
            at !== null ? [Math.max(0, at - 1), Math.min(value.length, at + 1)] : null,
        );
        return out;
    }
    if (!isPlainObject(parsed.value)) {
        push("json-not-object", "genfunc-params は { } で囲んだオブジェクトで書く。");
        return out;
    }
    const obj = parsed.value;
    const gdef = getGenfuncDef(info.el.getAttribute("genfunc") ?? "");

    // キーの確認（知らない引数・効かない引数・値の型）
    const visitKeys = (o: Record<string, unknown>, defs: readonly JsonKeyDef[], prefix: string) => {
        for (const [k, v] of Object.entries(o)) {
            const keyPath = prefix ? `${prefix}.${k}` : k;
            const kd = defs.find((d) => d.key === k);
            if (!kd) {
                push("genfunc-unknown-key", `「${k}」は ${gdef!.name} の引数に無いので使われない。名前を確かめる。`, keyPath, findJsonKeyRange(value, k));
                continue;
            }
            if (kd.status === "dead") {
                push("genfunc-dead-key", `「${k}」は効かない引数。${kd.description}`, keyPath, findJsonKeyRange(value, k));
                continue;
            }
            const actual = typeof v === "string" && /^#\{([^}]+)\}$/.test(v) ? wholeRefValue(env, v) : { known: true, value: v };
            if (!actual.known || actual.value === undefined) continue;
            const mismatch = typeMismatch(actual.value, kd.type);
            if (mismatch) {
                push(
                    "genfunc-type",
                    `「${k}」の値${typeof v === "string" && v.startsWith("#{") ? `（${v} の値）` : ""}が${mismatch}。`,
                    keyPath,
                    findJsonKeyRange(value, k),
                );
            }
            if (kd.type.kind === "object" && kd.type.keys.length > 0 && isPlainObject(actual.value)) visitKeys(actual.value, kd.type.keys, keyPath);
        }
    };
    if (gdef) visitKeys(obj, gdef.params, "");

    // 文字列の中の参照（$引数 は使えない。値全体が "#{変数}" なら型を保って渡し、無ければ省かれる）
    const visitValues = (v: unknown, keyPath: string) => {
        if (typeof v === "string") {
            if (!v.includes("#{") && !/\$[A-Za-z_]/.test(v)) return;
            const whole = /^#\{([^}]+)\}$/.exec(v);
            const range = locateString(value, v);
            const tpl = analyzeTemplate(v);
            for (const p of tpl.problems) {
                if (p.code === "template-bare-arg") continue; // genfunc-params の文字列はそのまま渡るので $ は文字
                push(p.code, p.message, keyPath, range);
            }
            for (const r of tpl.refs) {
                if (r.isArg) {
                    push("genfunc-arg", `genfunc-params では $引数（${r.path}）は使えない（常に空になる）。変数リストのパスを書く。`, keyPath, range);
                    continue;
                }
                const issues = checkVarRef(env, info, r.path, {
                    attr: name,
                    range: range ?? [0, 0],
                    scope: new Map(),
                    missingCode: whole ? "genfunc-ref-omitted" : "var-missing",
                    missingNote: whole ? "この引数は省かれ、生成関数の既定値が使われる。" : "空の文字に置き換わる。",
                });
                for (const iss of issues) {
                    iss.key = keyPath;
                    if (!range) delete iss.range;
                    out.push(iss);
                }
            }
            return;
        }
        if (Array.isArray(v)) v.forEach((x, i) => visitValues(x, `${keyPath}[${i}]`));
        else if (isPlainObject(v)) for (const [k, x] of Object.entries(v)) visitValues(x, keyPath ? `${keyPath}.${k}` : k);
    };
    visitValues(obj, "");

    // train の lineLabel は wholeLength と組で使う（無いと位置が NaN。D §4）
    if (gdef?.name === "train" && obj.lineLabel !== undefined && obj.lineLabel !== null && !("wholeLength" in obj)) {
        push("genfunc-lineLabel-wholeLength", "lineLabel を使うときは wholeLength（編成の全長）も書く。無いと路線名の位置が NaN になり描かれない。", "lineLabel", findJsonKeyRange(value, "lineLabel"));
    }
    return out;
}

/** 値全体が "#{変数}" の文字列の値（変数リストが無ければ不明） */
function wholeRefValue(env: Env, v: string): { known: boolean; value: unknown } {
    if (!env.opts.hasVars) return { known: false, value: undefined };
    const path = /^#\{([^}]+)\}$/.exec(v)![1].trim();
    if (path.startsWith("$")) return { known: false, value: undefined };
    return { known: true, value: resolveDrawParam(path, env.opts.drawParams) };
}

/** JSON の文字列の値の位置（最初に見つかったもの） */
function locateString(text: string, s: string): [number, number] | null {
    const needle = JSON.stringify(s);
    const idx = text.indexOf(needle);
    return idx >= 0 ? [idx, idx + needle.length] : null;
}

/** 値が型に合わないときの説明（合えば null） */
function typeMismatch(v: unknown, t: JsonValueType): string | null {
    const k = kindOfValue(v);
    // null は既定値を上書きする指定として使われる（"carLabels": null など。D §1.3）ので型を問わない
    if (k === "null") return null;
    switch (t.kind) {
        case "number":
            return k === "number" ? null : `数値でない（${k === "string" ? `文字列 ${JSON.stringify(v)}` : k}）。数値で書く`;
        case "boolean":
            return k === "boolean" ? null : `true / false でない（${k}）`;
        case "string":
            return k === "string" ? null : `文字列でない（${k}）`;
        case "color":
            return k === "string" ? null : `色の文字列でない（${k}）`;
        case "enum":
            return typeof v === "string" && t.options.some((o) => o.value === v)
                ? null
                : `選択肢（${t.options.map((o) => o.value).join(" / ")}）に無い`;
        case "object":
            return k === "object" ? null : `オブジェクトでない（${k}）`;
        case "array":
            return k === "array" ? null : `配列でない（${k}）`;
        case "union":
            return t.options.some((o) => typeMismatch(v, o) === null) ? null : "書ける型のどれにも合わない";
        default:
            return null;
    }
}

// ------------------------------------------------------------
// data-style
// ------------------------------------------------------------

/** data-style の確認（JSON として読めるか、特別扱いのキーの選択肢） */
function checkDataStyle(info: ElemInfo, value: string): Issue[] {
    const parsed = parseJsonWithPosition(value);
    if (!parsed.ok) {
        const at = parsed.position;
        return [
            makeIssue(
                info.id,
                "style-parse",
                `data-style が JSON として読めない（${parsed.message}）。エンジンが例外を出し、文字が描かれない。キーと文字列を "" で囲み、項目を , で区切る。`,
                at !== null ? { attr: "data-style", range: [Math.max(0, at - 1), Math.min(value.length, at + 1)] } : { attr: "data-style" },
            ),
        ];
    }
    if (!isPlainObject(parsed.value)) {
        return [makeIssue(info.id, "style-parse", "data-style は { } で囲んだオブジェクトで書く。", { attr: "data-style" })];
    }
    const out: Issue[] = [];
    for (const kd of getStyleKeyDefs()) {
        if (kd.type.kind !== "enum" || !(kd.key in parsed.value)) continue;
        const v = parsed.value[kd.key];
        if (typeof v === "string" && kd.type.options.some((o) => o.value === v)) continue;
        const range = findJsonKeyRange(value, kd.key);
        out.push(
            makeIssue(
                info.id,
                "style-enum",
                `data-style の ${kd.key} の値 ${JSON.stringify(v)} は選択肢に無い。${kd.type.otherwise ?? ""}。選べる値: ${kd.type.options.map((o) => o.value).join(" / ")}。`,
                range ? { attr: "data-style", key: kd.key, range } : { attr: "data-style", key: kd.key },
            ),
        );
    }
    return out;
}

// ------------------------------------------------------------
// 参照
// ------------------------------------------------------------

/** url(#id) と href="#id" の参照先 */
function checkUrlRefs(env: Env, info: ElemInfo, name: string, value: string): Issue[] {
    const out: Issue[] = [];
    const ids = env.index.ids;
    const check = (id: string, start: number, end: number) => {
        if (id && !ids.has(id)) {
            out.push(
                makeIssue(
                    info.id,
                    "ref-url-missing",
                    `参照先の id「${id}」がこのファイルに無い。defs にその id の定義を置くか、id を確かめる（重ねて使うヘッダー・ボディの側にあるなら問題ない）。`,
                    { attr: name, range: [start, end] },
                ),
            );
        }
    };
    let idx = value.indexOf("url(");
    while (idx >= 0) {
        const close = value.indexOf(")", idx);
        if (close < 0) {
            out.push(
                makeIssue(info.id, "ref-url-syntax", `「${value.slice(idx)}」の閉じ括弧「)」が無いので、参照として読まれない。url(#id) と書く。`, {
                    attr: name,
                    range: [idx, value.length],
                }),
            );
            break;
        }
        const inner = value.slice(idx + 4, close).trim().replace(/^["']|["']$/g, "");
        if (inner.startsWith("#")) check(inner.slice(1), idx, close + 1);
        idx = value.indexOf("url(", close);
    }
    if ((name === "href" || name === "xlink:href") && value.startsWith("#")) check(value.slice(1), 0, value.length);
    return out;
}

/** shadowId（乗算影の名前。カンマ区切り） */
function checkShadowId(env: Env, info: ElemInfo, value: string): Issue[] {
    const out: Issue[] = [];
    let pos = 0;
    for (const part of value.split(",")) {
        const n = part.trim();
        const start = value.indexOf(n, pos);
        pos = start + n.length;
        if (!n || env.index.shadowNames.has(n)) continue;
        out.push(
            makeIssue(
                info.id,
                "ref-shadow-missing",
                `乗算影「${n}」が無い（lcdParts="mulShadow" で shadowId="${n}" のものが無い）ので、影は付かない。名前を確かめる。`,
                { attr: "shadowId", range: [start, start + n.length] },
            ),
        );
    }
    return out;
}

/** lcd-funcCall（関数の参照・渡す引数） */
function checkFuncCall(env: Env, info: ElemInfo, value: string): Issue[] {
    const out: Issue[] = [];
    const { registered, allDefs, externalArgs } = env.index.funcs;
    const entry = registered.get(value);
    if (!entry) {
        out.push(
            allDefs.has(value)
                ? makeIssue(info.id, "ref-func-no-area", `関数「${value}」に funcArea が無いので登録されず、この呼び出しは展開されない（描かれない）。関数定義に funcArea を追加する。`, {
                      attr: "lcd-funcCall",
                  })
                : makeIssue(info.id, "ref-func-missing", `関数「${value}」が定義されていないので、この呼び出しは展開されない（描かれない）。関数名を確かめる。`, {
                      attr: "lcd-funcCall",
                  }),
        );
        return out;
    }
    // 関数が使う $引数 が渡されているか（関数の中の呼び出しは、外側の呼び出しで確かめる）
    if (info.ctx.funcName === null) {
        const need = Array.from(externalArgs.get(value) ?? []);
        const missing = need.filter((n) => !info.scope.has(n));
        if (missing.length) {
            const list = missing.map((n) => `$${n}`).join("・");
            out.push(
                makeIssue(
                    info.id,
                    "func-arg-missing",
                    `関数「${value}」は ${list} を使うが、この呼び出しでは渡されていない（未定義になる）。arrange・slot の中で lcd-arg="${missing[0]}:配列のパス" を書いて渡す。`,
                    { attr: "lcd-funcCall" },
                ),
            );
        }
    }
    return out;
}

/** 呼び出し側の属性が、関数の中身の一番上の要素の同じ属性を上書きする */
function checkCallOverride(env: Env, info: ElemInfo, name: string, value: string): Issue[] {
    const entry = env.index.funcs.registered.get(info.el.getAttribute("lcd-funcCall") ?? "");
    if (!entry) return [];
    const hit = entry.content.filter((c) => c.hasAttribute(name) && c.getAttribute(name) !== value);
    if (!hit.length) return [];
    const sample = hit[0].getAttribute(name);
    return [
        makeIssue(
            info.id,
            "func-call-override",
            `呼び出し側の ${name}="${value}" は、関数「${entry.name}」の中身の一番上の要素（${hit.length}個）の ${name}="${sample}" を上書きする。両方の条件を使いたいなら、中身を group で包む。`,
            { attr: name },
        ),
    ];
}
