// 要素の「種類」の定義（spec.md §4）。
// 種類IDの文字列と置き場所の規則は src/schema/（パラメータ定義表）が定義元。ここはその再エクスポートと model 固有の集合。
// このファイルは DOM に依存しない（判定そのものは classify.ts）。

import { KIND_IDS, LCD_PARTS_TO_KIND as SCHEMA_LCD_PARTS_TO_KIND } from "../schema/kinds";
import { getPlacement } from "../schema/placement";
import type { KindId, Placement as SchemaPlacement } from "../schema/types";

// 種類IDの定義元は src/schema/types.ts の KindId に一本化した（段階2c）。
// model は schema に依存してよいが、schema は model に依存しない（循環させない）。

/** エディタが扱う要素の種類（src/schema の KindId と同じもの） */
export type ElementKind = KindId;

/** 全種類の一覧（表示順の目安を兼ねる。schema の KIND_IDS をそのまま使う） */
export const ELEMENT_KINDS: readonly ElementKind[] = KIND_IDS;

/** lcdParts の値 → 種類（static は tagName で image と分かれるので classify 側で扱う。schema の表を使う） */
export const LCD_PARTS_TO_KIND: Readonly<Record<string, ElementKind>> = SCHEMA_LCD_PARTS_TO_KIND;

/**
 * 子要素を種類ごとに解釈する「入れ物」の種類。
 * これらの直下にある lcdParts なしの要素は下絵（underlay。描画されない）になる。
 * それ以外の種類の中にある lcdParts なしの要素は、親の一部（inner）として扱う。
 */
export const CONTAINER_KINDS: ReadonlySet<ElementKind> = new Set<ElementKind>([
    "root",
    "group",
    "arrange",
    "slot",
    "funcDef",
    "text",
]);

/** 子孫の座標をまとめて動かす種類（g 系。geometry の移動・拡大縮小で子孫を書き換える） */
export const GROUP_LIKE_KINDS: ReadonlySet<ElementKind> = new Set<ElementKind>([
    "group",
    "arrange",
    "slot",
    "text",
    "funcDef",
]);

// ---------------------------------------------------------------------------
// 置き場所の規則（規則そのものは src/schema/placement.ts の getPlacement に一本化した）
// ---------------------------------------------------------------------------

/** 置き場所の判定結果。warn は「置けるが描画されない・意図と違う可能性がある」（schema の Placement と同じ） */
export type Placement = SchemaPlacement;

/**
 * 親の種類 parent の直下に、種類 child の要素を置けるか。
 * 判定は schema の getPlacement に委ねる（規則を1か所にするため。02a §9「src/model/ との関係」）。
 * - no: 構造として壊れる（funcDef を svg 直下以外に置く等）。UI は追加を許さない
 * - warn: 置けるがエンジンが描かない・無視する。UI は警告を出す（spec.md §8.2「置き場所」）
 * @param insideContainer 親より上に arrange / slot があるか（group が arrange の中にある場合など）
 */
export function canPlace(parent: ElementKind, child: ElementKind, insideContainer = false): Placement {
    return getPlacement(parent, child, { insideContainer });
}
