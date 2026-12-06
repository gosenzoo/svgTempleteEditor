// ============================================================
// data-style（textBox・textLine の文字の書式。JSON）のキーの定義。
// 特別扱いされる4キー（textAnchor・letterSpacing・stroke・isComIcon）と、よく使う CSS。
// 定義にないキーも CSS としてそのまま出力される（camelCase → kebab-case）。
// 根拠: C §1.3、TextDrawer.js（public/engine/utility/TextDrawer.js）
// ============================================================
import type { JsonKeyDef } from "./types";

/** data-style のキー */
export const STYLE_KEY_DEFS: readonly JsonKeyDef[] = [
    {
        key: "textAnchor",
        label: "横の揃え",
        role: "special",
        type: {
            kind: "enum",
            options: [
                { value: "start", label: "左" },
                { value: "middle", label: "中央" },
                { value: "end", label: "右" },
            ],
            otherwise: "選択肢にない値は start と同じ",
        },
        default: "start",
        description:
            "枠の中の横の揃え。SVG の text-anchor は使わず、エンジンが x を計算して常に text-anchor:start で出力する。",
        // TextBlockObj は lcd-holAlign（無ければ left）から textAnchor を作って必ず上書きする
        caution:
            "文中アイコンがあるときは効かない（常に左詰め）。text の textLine では効かない（行の揃えは text の lcd-holAlign で決まり、書かなければ左）。",
        status: "active",
        source: ["C §1.3"],
    },
    {
        key: "letterSpacing",
        label: "字の間隔",
        role: "special",
        cssName: "letter-spacing",
        type: {
            kind: "union",
            options: [
                { kind: "string", suggestions: ["0px", "4px", "10px"] },
                { kind: "record", keyLabel: "文字数", value: { kind: "string" } },
            ],
        },
        description:
            "字の間隔。\"5px\" のような文字列か、文字数ごとの値 {\"2\": \"30px\", \"3\": \"20px\"}（文字数に合うキーが無ければ 0px）。幅の計算に (文字数 − 1) × 値 を加える。文中アイコンがあるときは、文字とアイコンの間隔にも使う。",
        caution: "文中アイコンがあるときの「文字数」は、文字数 ＋ アイコンの数。CSS の letter-spacing にも出力される。",
        status: "active",
        source: ["C §1.3"],
    },
    {
        key: "stroke",
        label: "縁取り",
        role: "special",
        type: {
            kind: "object",
            merge: "replace",
            keys: [
                {
                    key: "strokeWidth",
                    label: "縁取りの太さ",
                    type: { kind: "number", min: 0, unit: "px" },
                    description: "縁取りの太さ。0 より大きいと、同じ文字を太さ × 2 の線で描いて背面に置く。",
                    status: "active",
                    source: ["C §1.3"],
                },
                {
                    key: "stroke",
                    label: "縁取りの色",
                    type: { kind: "color" },
                    description: "縁取りの色。",
                    status: "active",
                    source: ["C §1.3"],
                },
            ],
        },
        description: "文字の縁取り {\"strokeWidth\": 数値, \"stroke\": 色}。CSS には出力されない。",
        status: "active",
        source: ["C §1.3"],
    },
    {
        key: "isComIcon",
        label: "アイコンも一緒に縮める",
        role: "special",
        type: { kind: "boolean" },
        default: false,
        description:
            "文中アイコンがあって枠の幅を超えたとき、true ならアイコンも含めて全体を同じ比率で縮める。false（既定）ならアイコンと間隔はそのままで文字だけ縮める。",
        caution: "true（真偽値）のときだけ真。CSS にも is-com-icon:true として出力される（無害）。",
        status: "active",
        source: ["C §1.3"],
    },
    {
        key: "fontFamily",
        label: "フォント",
        role: "css",
        cssName: "font-family",
        type: { kind: "string", suggestions: ["BIZ UDGothic", "sans-serif", "M PLUS 1", "Overused Grotesk"] },
        description: "フォント。字の高さ・幅の測定にも使う。",
        caution:
            "未記入だと測定が 'undefined' フォントになる。複数のフォントを書くと、幅の測定では全体を1つの名前として扱うため、意図と違うフォントで測られる可能性がある（C 不明点16）。エディタとLCD本体で読み込むのは BIZ UDGothic・M PLUS 1・Overused Grotesk。",
        status: "active",
        source: ["C §1.3", "C 不明点16", "D §3.3"],
    },
    {
        key: "fontWeight",
        label: "太さ",
        role: "css",
        cssName: "font-weight",
        type: { kind: "string", suggestions: ["400", "600", "700", "bold", "normal"] },
        description: "文字の太さ。幅の測定にも使う。",
        caution: "\"regular\" は幅の測定では normal として扱われるが、CSS としては無効な値のまま出力される。",
        status: "active",
        source: ["C §1.3"],
    },
    {
        key: "fill",
        label: "文字の色",
        role: "css",
        cssName: "fill",
        type: { kind: "color" },
        description: "文字の色。lcd-color があれば上書きされる。",
        status: "active",
        source: ["C §1.3"],
    },
    {
        key: "textShadow",
        label: "文字の影",
        role: "css",
        cssName: "text-shadow",
        type: { kind: "string", suggestions: ["0 0 4px rgba(0, 0, 0, 0.5)"] },
        description: "CSS の text-shadow。",
        status: "active",
        source: ["C §1.3"],
    },
    {
        key: "opacity",
        label: "不透明度",
        role: "css",
        cssName: "opacity",
        type: { kind: "number", min: 0 },
        description: "CSS の opacity（0〜1）。",
        status: "active",
        source: ["C §1.3"],
    },
];

/** キャメルケースのキーを CSS のプロパティ名（kebab-case）にする（TextDrawer と同じ変換） */
export function styleKeyToCss(key: string): string {
    return key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}
