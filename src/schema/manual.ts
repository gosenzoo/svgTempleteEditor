// ============================================================
// 定義表から docs/manual.md のパラメータの章（Markdown）を作る。
// 手書きの章（エディタの操作方法など）は目印コメントの外に書き、再生成しても消えないようにする。
// 実行: node scripts/generateManual.mjs（docs/design/02a-schema.md §6）
// ============================================================
import {
    ALL_ATTR_DEFS,
    CATEGORY_INFO,
    ENGINE_NOTES,
    EXPRESSION_GRAMMAR_MD,
    GLOBAL_DEAD_ATTRS,
    KIND_IDS,
    KIND_INFO,
    PLACEMENT_RULES,
    VALUE_FORMAT_INFO,
    getAllAttrDefsForKind,
    getGenfuncDefs,
    getStyleKeyDefs,
} from "./index";
import { kindHeading, manualKindAnchor } from "./manualSlug";
import type { AttrDef, JsonKeyDef, JsonValueType, KindId, ValueType } from "./types";

/** 生成部分の始まりの目印 */
export const MANUAL_BEGIN = "<!-- BEGIN GENERATED: schema（npm run gen:manual 相当で生成。この目印の間は手で編集しない） -->";
/** 生成部分の終わりの目印 */
export const MANUAL_END = "<!-- END GENERATED: schema -->";

// ---------------------------------------------------------------------------
// 書式の補助
// ---------------------------------------------------------------------------

/**
 * 説明の文の中の「<」を、インラインコード（`…`）の外だけ &lt; にする（段階7）。
 * 説明に <image> や <g transform> のような要素名をそのまま書いていると、Markdown の表示（GitHub・/manual ページ）で
 * HTML のタグとして解釈されて消えるため。コードの中は文字どおりに表示されるので逃がさない。
 */
export function escapeTagsOutsideCode(text: string): string {
    return text
        .split(/(`+[^`]*`+)/)
        .map((part, i) => (i % 2 === 1 ? part : part.replace(/</g, "&lt;")))
        .join("");
}

/** 説明の文（表の外）に入れる文字 */
function prose(text: string): string {
    return escapeTagsOutsideCode(text);
}

/** 表のセルに入れる文字（< と | と改行を逃がす） */
function cell(text: string | undefined | null): string {
    if (!text) return "";
    return escapeTagsOutsideCode(text).replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
}

/** インラインコード（中に ` があれば2重にする） */
function code(text: string): string {
    return text.includes("`") ? `\`\` ${text} \`\`` : `\`${text}\``;
}

const CATEGORY_LABEL = new Map(CATEGORY_INFO.map((c) => [c.id, c.label]));

const STATUS_LABEL: Record<AttrDef["status"], string> = {
    active: "有効",
    dead: "**効かない**",
    editorOnly: "エディタ専用",
};

const DEAD_REASON_LABEL: Record<NonNullable<AttrDef["deadReason"]>, string> = {
    unread: "読まれない",
    noEffect: "効果がない",
    typo: "表記ゆれ",
    notOutput: "出力されない",
};

/** 属性の型の表示 */
export function describeType(type: ValueType): string {
    switch (type.kind) {
        case "number": {
            const parts = [type.integer ? "整数" : "数値"];
            if (type.min !== undefined || type.max !== undefined) parts.push(`${type.min ?? ""}〜${type.max ?? ""}`);
            if (type.unit) parts.push(`単位 ${type.unit}`);
            if (type.acceptsUnit) parts.push("単位付きも可");
            return parts.join("、");
        }
        case "string":
            return type.suggestions ? `文字列（例: ${type.suggestions.map(code).join(" / ")}）` : "文字列";
        case "boolean":
            return `真偽（${code("true")} のときだけ真）`;
        case "enum":
            return (
                type.options.map((o) => `${code(o.value)}（${o.label}）`).join(" / ") + (type.otherwise ? `。${type.otherwise}` : "")
            );
        case "color":
            return "色";
        case "json":
            return type.schema === "dataStyle" ? "JSON（[data-style のキー](#data-style-のキー)）" : "JSON（[生成部品の引数](#生成部品の引数)）";
        case "text":
            return type.multiline ? "文（複数行）" : "文";
        case "expr":
            return "式";
        case "idList":
            return "名前の並び（カンマ区切り）";
        case "svg":
            return `SVG の書式（${type.syntax}）`;
    }
}

/** JSON の値の型の表示 */
export function describeJsonType(type: JsonValueType): string {
    switch (type.kind) {
        case "number":
            return (type.integer ? "整数" : "数値") + (type.min !== undefined ? `（${type.min} 以上）` : "");
        case "string":
            return type.suggestions ? `文字列（例: ${type.suggestions.map(code).join(" / ")}）` : "文字列";
        case "boolean":
            return "真偽値";
        case "enum":
            return type.options.map((o) => `${code(JSON.stringify(o.value))}（${o.label}）`).join(" / ") + (type.otherwise ? `。${type.otherwise}` : "");
        case "color":
            return type.nullable ? "色 / null" : "色";
        case "object":
            return type.merge === "oneLevel" ? "オブジェクト（既定値と1段マージ）" : type.merge === "replace" ? "オブジェクト（丸ごと置換）" : "オブジェクト";
        case "array":
            return `${describeJsonType(type.item)} の配列${type.nullable ? " / null" : ""}`;
        case "record":
            return `辞書（キー: ${type.keyLabel}、値: ${describeJsonType(type.value)}）`;
        case "union":
            return type.options.map(describeJsonType).join(" または ");
    }
}

/** 条件の表示（要素名・親・祖先） */
function describeCondition(def: AttrDef): string {
    const parts: string[] = [];
    if (def.conditionNote) parts.push(def.conditionNote);
    else {
        if (def.parentKinds) parts.push(`親: ${def.parentKinds.join(" / ")}`);
        if (def.notParentKinds) parts.push(`親が ${def.notParentKinds.join(" / ")} 以外`);
        if (def.ancestorKinds) parts.push(`祖先に ${def.ancestorKinds.join(" / ")}`);
        if (def.notAncestorKinds) parts.push(`祖先に ${def.notAncestorKinds.join(" / ")} が無い`);
    }
    if (def.tagNames) parts.push(`要素: ${def.tagNames.join(", ")}`);
    return parts.join("。");
}

/** 初期値の表示 */
function describeDefault(def: AttrDef): string {
    if (def.defaultNote) return def.default !== null ? `${code(def.default)}（${def.defaultNote}）` : def.defaultNote;
    if (def.default === null) return "なし";
    if (def.default === "") return "空";
    return code(def.default);
}

/** 必須の表示 */
function describeRequired(def: AttrDef): string {
    if (!def.required) return "";
    if (def.required === true) return "必須";
    return `${code(`${def.required.whenAttr}="${def.required.equals}"`)} のとき必須`;
}

/** 状態の表示 */
function describeStatus(def: AttrDef): string {
    let s = STATUS_LABEL[def.status];
    if (def.deadReason) s += `（${DEAD_REASON_LABEL[def.deadReason]}）`;
    if (def.correctName) s += `→ ${code(def.correctName)}`;
    return s;
}

/** 説明と注意をまとめる */
function describeText(description: string, caution?: string): string {
    return caution ? `${description}\n**注意**: ${caution}` : description;
}

/** JSON の値の表示 */
function jsonValue(v: unknown): string {
    if (v === undefined) return "";
    return code(JSON.stringify(v));
}

// ---------------------------------------------------------------------------
// 各節
// ---------------------------------------------------------------------------

function formatsSection(): string {
    const rows = Object.values(VALUE_FORMAT_INFO).map(
        (f) =>
            `| ${f.label}（${code(f.id)}） | ${cell(f.description)} | ${cell(f.syntax)} | ${cell(f.notAllowed)} | ${f.examples.map((e) => code(e)).join("<br>")} |`,
    );
    return [
        "### 値の書式（6分類）",
        "",
        "属性によって、変数の書き方がまったく違う。属性の表の「書式」の列がどれに当たるかを示す。",
        "",
        "| 書式 | 内容 | 書けるもの | 書けないもの | 例 |",
        "|---|---|---|---|---|",
        ...rows,
        "",
    ].join("\n");
}

function grammarSection(): string {
    // 節の見出しを1段下げる（### → ####）
    return ["### 式と変数の文法", "", EXPRESSION_GRAMMAR_MD.replace(/^### /gm, "#### ")].join("\n");
}

function placementSection(): string {
    const label = (k: KindId) => `${KIND_INFO[k].label}`;
    const rows = PLACEMENT_RULES.filter((r) => r.allowed.length > 0 || r.required.length > 0).map((r) => {
        const ignored = r.ignored.map((i) => `${code(i.kind)}: ${i.reason}`).join("\n");
        const required = r.required
            .map(
                (q) =>
                    `${code(q.kind)}（${q.severity === "error" ? "エラー" : "警告"}${q.whenParentKinds ? `。親が ${q.whenParentKinds.join(" / ")} のとき` : ""}${q.multiple ? `。複数あれば${q.multiple === "first" ? "最初" : "最後"}を使う` : ""}）: ${q.message}`,
            )
            .join("\n");
        return `| ${label(r.parent)}（${code(r.parent)}） | ${r.allowed.map(code).join(" ")} | ${cell(ignored)} | ${cell(required)} | ${cell(r.note)} |`;
    });
    return [
        "### 置き場所の制限",
        "",
        "- 関数定義（`funcDef`）と `defs` は svg 直下にだけ置ける。`defs` の直下には定義の項目だけを置く。",
        "- `text`・`generate` は svg 直下か group の中にだけ置ける。arrange・slot の中（その中の group を含む）では描かれない。",
        "- arrange・slot の直下で描かれるのは arrange・slot・textBox・numbering・static・group だけ。slot の直下の static は大きさ 0 なので描かれない。",
        "- 子を持たない種類（textBox・numbering・各範囲・関数呼び出し・mulShadow・generate など）の中身はエンジンに読まれない。",
        "",
        "| 親 | 置ける子 | 置けるが描かれない子 | 必須の子 | 補足 |",
        "|---|---|---|---|---|",
        ...rows,
        "",
    ].join("\n");
}

function attrTable(defs: readonly AttrDef[]): string {
    const rows = defs.map(
        (d) =>
            `| ${code(d.name)} | ${cell(d.label)} | ${CATEGORY_LABEL.get(d.category)} | ${cell(describeCondition(d))} | ${VALUE_FORMAT_INFO[d.format].label} | ${cell(describeType(d.type))} | ${cell(describeDefault(d))} | ${describeRequired(d)} | ${cell(describeText(d.description, d.caution))} | ${describeStatus(d)} |`,
    );
    return [
        "| 属性 | 表示名 | 分類 | 条件 | 書式 | 型・選択肢 | 初期値 | 必須 | 説明・注意 | 状態 |",
        "|---|---|---|---|---|---|---|---|---|---|",
        ...rows,
    ].join("\n");
}

function kindsSection(): string {
    const parts: string[] = ["### 種類ごとの説明と属性", ""];
    parts.push(
        "各種類で使える属性。「条件」の列は、親の種類・要素名などでその定義が当てはまる場合を示す（同じ属性名で条件ごとに意味や状態が違うものは行を分けた）。「状態」が効かないものは、書いても描画に影響しない。",
        "",
    );
    // 段階7: 種類の一覧（各節へのリンク）。アンカーは GitHub と /manual ページで同じ規則（manualSlug.ts）
    parts.push(
        "種類の一覧:",
        "",
        "| 種類 | lcdParts | 要素 | 描画 |",
        "|---|---|---|---|",
        ...KIND_IDS.map((kind) => {
            const info = KIND_INFO[kind];
            const tags = info.tagNames.length > 0 ? info.tagNames.map(code).join(" ") : "問わない";
            return `| [${cell(info.label)}](#${manualKindAnchor(kind)})（${code(kind)}） | ${info.lcdParts ? code(info.lcdParts) : ""} | ${tags} | ${info.drawn ? "される" : "されない"} |`;
        }),
        "",
    );
    for (const kind of KIND_IDS) {
        const info = KIND_INFO[kind];
        // 見出しは manualSlug.kindHeading と同じ（入力欄のヒントのリンクがこの見出しのアンカーを指す）
        parts.push(`#### ${kindHeading(kind)}`, "");
        parts.push(prose(info.description), "");
        const meta: string[] = [];
        if (info.lcdParts) meta.push(`lcdParts: ${code(info.lcdParts)}`);
        meta.push(`要素: ${info.tagNames.length > 0 ? info.tagNames.map(code).join(" ") : "問わない"}`);
        meta.push(`描画: ${info.drawn ? "される" : "されない"}`);
        meta.push(`根拠: ${info.source.join("、")}`);
        parts.push(`- ${meta.join(" ／ ")}`);
        for (const note of info.notes) parts.push(`- ${prose(note)}`);
        parts.push("", "記述例:", "", "```xml", info.example, "```", "");
        const defs = getAllAttrDefsForKind(kind);
        if (defs.length > 0) parts.push(attrTable(defs), "");
        else parts.push("（この種類に固有の属性はない）", "");
    }
    return parts.join("\n");
}

function jsonKeyRows(keys: readonly JsonKeyDef[], prefix = ""): string[] {
    const rows: string[] = [];
    for (const k of keys) {
        const name = prefix + k.key;
        const def = k.defaultNote ? (k.default !== undefined ? `${jsonValue(k.default)}（${k.defaultNote}）` : k.defaultNote) : k.default === undefined ? "なし" : jsonValue(k.default);
        const inner = k.innerDefault !== undefined ? jsonValue(k.innerDefault) : "";
        const status = k.status === "dead" ? "**効かない**" : "有効";
        rows.push(
            `| ${code(name)} | ${cell(k.label)} | ${cell(describeJsonType(k.type))} | ${cell(def)} | ${cell(inner)} | ${cell(describeText(k.description, k.caution))} | ${status} |`,
        );
        if (k.type.kind === "object" && k.type.keys.length > 0) rows.push(...jsonKeyRows(k.type.keys, `${name}.`));
    }
    return rows;
}

function styleSection(): string {
    const rows = getStyleKeyDefs().map((k) => {
        const role = k.role === "special" ? "特別扱い" : `CSS（${code(k.cssName ?? "")}）`;
        const def = k.default === undefined ? "なし" : jsonValue(k.default);
        const sub =
            k.type.kind === "object" ? `<br>中のキー: ${k.type.keys.map((s) => `${code(s.key)}（${s.label}、${describeJsonType(s.type)}）`).join("、")}` : "";
        return `| ${code(k.key)} | ${cell(k.label)} | ${role} | ${cell(describeJsonType(k.type))} | ${cell(def)} | ${cell(describeText(k.description, k.caution))}${sub} |`;
    });
    return [
        "### data-style のキー",
        "",
        "textBox と textLine の `data-style` は JSON で書く。`textAnchor`・`letterSpacing`・`stroke`・`isComIcon` はエンジンが特別扱いし、それ以外のキーは CSS としてそのまま `style` に出力される（キーはキャメルケースで書き、`fontFamily` → `font-family` のように変換される）。表にないキーも書ける。",
        "",
        "```json",
        '{"fontFamily": "BIZ UDGothic", "fontWeight": "600", "textAnchor": "middle", "fill": "rgb(255, 255, 255)", "letterSpacing": {"2": "30px", "3": "20px"}, "stroke": {"strokeWidth": 3, "stroke": "#000"}}',
        "```",
        "",
        "| キー | 表示名 | 扱い | 型 | 初期値 | 説明・注意 |",
        "|---|---|---|---|---|---|",
        ...rows,
        "",
    ].join("\n");
}

function genfuncSection(): string {
    const parts: string[] = [
        "### 生成部品の引数",
        "",
        "`genfunc-params` に JSON で書く。書かなかった引数は「初期値」になる（「関数の既定値」は生成関数自体が持つ値で、通常は使われない）。文字列の値の全体が `\"#{パス}\"` なら変数の値を型を保って渡す（未定義ならその引数を省いて初期値を使う）。`null` を書くと初期値を上書きする。`$引数` は使えない。",
        "",
    ];
    for (const g of getGenfuncDefs()) {
        parts.push(`#### ${g.label}（${code(`genfunc="${g.name}"`)}）`, "", prose(g.description), "");
        parts.push(`- 合成: ${prose(g.mergeNote)}`);
        for (const c of g.cautions) parts.push(`- 注意: ${prose(c)}`);
        parts.push(`- 根拠: ${g.source.join("、")}`, "", "記述例:", "", "```json", g.example, "```", "");
        parts.push(
            "| 引数 | 表示名 | 型 | 初期値 | 関数の既定値 | 説明・注意 | 状態 |",
            "|---|---|---|---|---|---|---|",
            ...jsonKeyRows(g.params),
            "",
        );
    }
    return parts.join("\n");
}

function deadSection(): string {
    const rows: string[] = [];
    for (const d of GLOBAL_DEAD_ATTRS) {
        rows.push(`| ${code(d.name)} | すべて | ${describeStatus(d)} | ${cell(describeText(d.description, d.caution))} |`);
    }
    for (const d of ALL_ATTR_DEFS.filter((x) => x.status === "dead")) {
        const where = `${d.kinds.map(code).join(" ")}${describeCondition(d) ? `（${describeCondition(d)}）` : ""}`;
        rows.push(`| ${code(d.name)} | ${cell(where)} | ${describeStatus(d)} | ${cell(d.description)} |`);
    }
    for (const g of getGenfuncDefs()) {
        const walk = (keys: readonly JsonKeyDef[], prefix: string) => {
            for (const k of keys) {
                if (k.status === "dead") rows.push(`| ${code(prefix + k.key)} | ${code(`genfunc="${g.name}"`)} の引数 | **効かない** | ${cell(k.description)} |`);
                if (k.type.kind === "object") walk(k.type.keys, `${prefix}${k.key}.`);
            }
        };
        walk(g.params, "");
    }
    const editorOnly = ALL_ATTR_DEFS.filter((x) => x.status === "editorOnly").map(
        (d) => `| ${code(d.name)} | ${d.kinds.map(code).join(" ")} | ${cell(d.description)} |`,
    );
    return [
        "### 効かない属性の一覧",
        "",
        "書いても描画に影響しない属性。エディタは警告を出す（保存では保つ）。",
        "",
        "| 属性 | 対象 | 状態 | 内容 |",
        "|---|---|---|---|",
        ...rows,
        "",
        "#### エディタだけが使う属性",
        "",
        "エンジンは読まないが、エディタやブラウザで見たときの目印・操作に使う属性。",
        "",
        "| 属性 | 対象 | 内容 |",
        "|---|---|---|",
        ...editorOnly,
        "",
    ].join("\n");
}

function notesSection(): string {
    const parts = ["### エンジンの既知の注意点", "", "描画機構（public/engine/）のコードを読んで分かった、意図と違う結果になりやすい挙動。", ""];
    ENGINE_NOTES.forEach((n, i) => {
        const tags = [...n.kinds.map(code), ...n.attrs.map(code)].join(" ");
        parts.push(`${i + 1}. **${prose(n.title)}** — ${prose(n.body)}${tags ? `（関係: ${tags}）` : ""}（根拠: ${n.source.join("、")}）`);
    });
    parts.push("");
    return parts.join("\n");
}

/** パラメータの章（生成部分の中身。目印は含まない） */
export function generateParameterChapter(): string {
    return [
        "## パラメータ（定義表から生成）",
        "",
        "この章は `src/schema/`（パラメータ定義表）から生成している。根拠は `docs/survey/`（A: Drawer コア、B: arrange / slot、C: 文字・アイコン、D: 生成部品・実テンプレート）の節。",
        "",
        formatsSection(),
        grammarSection(),
        placementSection(),
        kindsSection(),
        styleSection(),
        genfuncSection(),
        deadSection(),
        notesSection(),
    ].join("\n");
}

/** 手書きの章のひな形（docs/manual.md がまだ無いときに使う） */
const HANDWRITTEN_SKELETON = [
    "# svgTempleteEditor マニュアル",
    "",
    "LCD再現アプリ（trainLCD）の描画機構が読むテンプレートSVGを、GUIで作成・編集するエディタの説明書。",
    "",
    "<!-- 手書きの章（エディタの操作方法など）は、下の生成部分の目印の外に書く。生成部分は再生成で上書きされる。 -->",
    "",
    "## エディタの操作方法",
    "",
    "（後の段階で書く）",
    "",
].join("\n");

/**
 * 既存の docs/manual.md の内容に、生成部分を差し込む。
 * - 目印があれば、目印の間だけを置き換える（手書きの部分はそのまま）
 * - 目印が無ければ末尾に足す。ファイルが無ければ（existing が null）ひな形を作る
 */
export function mergeManual(existing: string | null, chapter: string = generateParameterChapter()): string {
    const block = `${MANUAL_BEGIN}\n\n${chapter.trimEnd()}\n\n${MANUAL_END}`;
    if (existing === null) return `${HANDWRITTEN_SKELETON}\n${block}\n`;
    const begin = existing.indexOf(MANUAL_BEGIN);
    const end = existing.indexOf(MANUAL_END);
    if (begin >= 0 && end > begin) {
        return existing.slice(0, begin) + block + existing.slice(end + MANUAL_END.length);
    }
    return `${existing.trimEnd()}\n\n${block}\n`;
}

/**
 * 目印 begin〜end の間を chapter で置き換える（段階7。確認のコードの表など、2つ目以降の生成部分に使う）。
 * 目印が無ければ何もしない（置き場所は手書きの章の側で目印を書いて決める）。
 */
export function mergeGeneratedBlock(existing: string, begin: string, end: string, chapter: string): string {
    const b = existing.indexOf(begin);
    const e = existing.indexOf(end);
    if (b < 0 || e <= b) return existing;
    return `${existing.slice(0, b)}${begin}\n\n${chapter.trimEnd()}\n\n${end}${existing.slice(e + end.length)}`;
}

/** 生成部分を取り出す（試験用。目印が無ければ null） */
export function extractGenerated(text: string): string | null {
    const begin = text.indexOf(MANUAL_BEGIN);
    const end = text.indexOf(MANUAL_END);
    if (begin < 0 || end <= begin) return null;
    return text.slice(begin, end + MANUAL_END.length);
}
