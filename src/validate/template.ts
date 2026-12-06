// ============================================================
// テンプレート（#{変数}・#{$引数}）と、lcdText の文中アイコン（「:」区切り）の解析。
// エンジン: LcdPartsObj.resolveTemplate（正規表現 /#\{([^}]+)\}/g）、
//           TextDrawer.create / createIconTextByArea（展開後の文字列に「:」があればアイコンの書き方）。
// 根拠: survey A §5.4、C §0・§2、D §1.3。
// ============================================================
import { resolveArgToken, resolveDrawParam } from "./path";

/** テンプレートの中の参照 #{…} */
export interface TemplateRef {
    /** 中身（前後の空白を除いたもの。エンジンが解決するパス） */
    path: string;
    /** $ で始まる（引数の参照） */
    isArg: boolean;
    /** #{ から } までの位置 [start, end) */
    start: number;
    end: number;
}

/** テンプレートの問題 */
export interface TemplateProblem {
    code: "template-unclosed" | "template-empty-ref" | "template-bare-arg";
    level: "error" | "warning";
    message: string;
    start: number;
    end: number;
}

/** テンプレートの解析結果 */
export interface TemplateAnalysis {
    refs: TemplateRef[];
    problems: TemplateProblem[];
    /** 参照以外の文字の部分（位置つき） */
    literals: { text: string; start: number; end: number }[];
}

/** エンジンと同じ正規表現（中身は } 以外の1文字以上） */
const REF_RE = /#\{([^}]+)\}/g;

/** テンプレートを解析する */
export function analyzeTemplate(text: string): TemplateAnalysis {
    const refs: TemplateRef[] = [];
    const problems: TemplateProblem[] = [];
    const literals: TemplateAnalysis["literals"] = [];
    let last = 0;
    REF_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = REF_RE.exec(text)) !== null) {
        if (m.index > last) literals.push({ text: text.slice(last, m.index), start: last, end: m.index });
        const path = m[1].trim();
        refs.push({ path, isArg: path.startsWith("$"), start: m.index, end: m.index + m[0].length });
        if (path === "") {
            problems.push({
                code: "template-empty-ref",
                level: "warning",
                message: "#{ } の中が空白だけ。空の文字に置き換わる。変数のパスを書く。",
                start: m.index,
                end: m.index + m[0].length,
            });
        }
        last = m.index + m[0].length;
    }
    if (last < text.length) literals.push({ text: text.slice(last), start: last, end: text.length });

    // 参照にならなかった「#{」（閉じ忘れ・中が空）は文字のまま出る
    for (const lit of literals) {
        let idx = lit.text.indexOf("#{");
        while (idx >= 0) {
            const abs = lit.start + idx;
            const empty = text.startsWith("#{}", abs);
            problems.push({
                code: empty ? "template-empty-ref" : "template-unclosed",
                level: empty ? "warning" : "error",
                message: empty
                    ? "#{} の中が空なので、「#{}」がそのまま文字として出る。変数のパスを書く。"
                    : "「#{」に対応する「}」が無い。参照として扱われず、文字のまま出る。「}」で閉じる。",
                start: abs,
                end: empty ? abs + 3 : text.length,
            });
            idx = lit.text.indexOf("#{", idx + 2);
        }
        // #{ } で囲まない $名前 は文字のまま出る（古い文書の「$引数 はすべての属性で置換」は誤り。C §8）
        // 閉じ忘れの #{ より後ろは参照の書きかけなので見ない
        const head = lit.text.includes("#{") ? lit.text.slice(0, lit.text.indexOf("#{")) : lit.text;
        const bare = /\$[A-Za-z_À-￿][\wÀ-￿]*/.exec(head);
        if (bare) {
            problems.push({
                code: "template-bare-arg",
                level: "warning",
                message: `「${bare[0]}」は #{ } で囲まないと置き換わらず、文字のまま出る。引数を使うなら #{${bare[0]}} と書く。`,
                start: lit.start + bare.index,
                end: lit.start + bare.index + bare[0].length,
            });
        }
    }
    problems.sort((a, b) => a.start - b.start);
    return { refs, problems, literals };
}

/** テンプレートを展開する（LcdPartsObj.resolveTemplate と同じ。null / undefined は空文字） */
export function expandTemplate(text: string, drawParams: unknown, args: Readonly<Record<string, unknown>>): string {
    if (!text) return "";
    return text.replace(/#\{([^}]+)\}/g, (_m, expr: string) => {
        const trimmed = expr.trim();
        const val = trimmed.startsWith("$") ? resolveArgToken(trimmed, args) : resolveDrawParam(trimmed, drawParams);
        return val != null ? String(val) : "";
    });
}

// ------------------------------------------------------------
// 文中アイコン（TextDrawer.createIconTextByArea）
// ------------------------------------------------------------

/** 文中アイコンの単位 */
export interface IconTextUnit {
    type: "text" | "icon";
    content: string;
}

/** 文中アイコンの分割の結果 */
export interface IconTextSplit {
    /** plain = 「:」が無い（普通の文字）、icon = 文中アイコンの書き方 */
    mode: "plain" | "icon";
    /** 「:」が対になっている（偶数個）。false ならエンジンは何も描かない */
    paired: boolean;
    /** 「:」の数 */
    colonCount: number;
    /** 空の部分を除いた単位（エンジンと同じ。奇数番目がアイコンのキー） */
    units: IconTextUnit[];
    /** アイコンのキー（出現順。重複あり） */
    iconKeys: string[];
}

/** 展開後の文字列を文中アイコンの規則で分ける（TextDrawer.js:44, 180-198 と同じ） */
export function splitIconText(text: string): IconTextSplit {
    if (!text.includes(":")) {
        return { mode: "plain", paired: true, colonCount: 0, units: text ? [{ type: "text", content: text }] : [], iconKeys: [] };
    }
    const list = text.split(":");
    const paired = list.length % 2 === 1;
    const units: IconTextUnit[] = [];
    list.forEach((s, i) => {
        if (s === "") return;
        units.push({ type: i % 2 === 0 ? "text" : "icon", content: s });
    });
    return {
        mode: "icon",
        paired,
        colonCount: list.length - 1,
        units,
        iconKeys: units.filter((u) => u.type === "icon").map((u) => u.content),
    };
}

/** 文中アイコンのキーの静的な位置（参照を含まないキーだけ） */
export interface StaticIconKey {
    key: string;
    start: number;
    end: number;
}

/** 静的な（変数の値によらない）文中アイコンの解析の結果 */
export interface StaticIconAnalysis {
    /** 文字の部分の「:」の数 */
    literalColons: number;
    /** 参照があり、その値に「:」が入る可能性がある */
    hasRefs: boolean;
    /** 文字だけで決まるアイコンのキー（参照を含まない区切り） */
    keys: StaticIconKey[];
}

/**
 * 展開する前のテンプレートで「:」を数える（変数リストが無いとき用）。
 * 参照の部分は値が分からないので、区切りの中に参照があるキーは数えない。
 */
export function analyzeIconTemplate(text: string, tpl: TemplateAnalysis = analyzeTemplate(text)): StaticIconAnalysis {
    // 参照の部分を目印の文字に置き換えて「:」で分ける（位置は保つ）
    const chars = text.split("");
    for (const r of tpl.refs) for (let i = r.start; i < r.end; i++) chars[i] = "\u0000";
    const masked = chars.join("");
    const keys: StaticIconKey[] = [];
    let colons = 0;
    let segStart = 0;
    let segIndex = 0;
    for (let i = 0; i <= masked.length; i++) {
        if (i === masked.length || masked[i] === ":") {
            const seg = masked.slice(segStart, i);
            if (segIndex % 2 === 1 && seg !== "" && !seg.includes("\u0000")) keys.push({ key: seg, start: segStart, end: i });
            if (i < masked.length) colons++;
            segStart = i + 1;
            segIndex++;
        }
    }
    return { literalColons: colons, hasRefs: tpl.refs.length > 0, keys };
}

/** text（複数行）の行の分け方: 展開後に「\n」（2文字）と改行で分ける（TextBlockObj.js:41-43） */
export function splitTextLines(expanded: string): string[] {
    return expanded ? expanded.replace(/\\n/g, "\n").split("\n") : [];
}
