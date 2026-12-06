// ============================================================
// 関数の呼び出しの循環と、展開の順による取りこぼし（survey A §3.4）。
// - 循環: 自己再帰・相互再帰は1段だけ展開され、残りの呼び出しは描かれない。
// - 展開の順: 定義の中身の呼び出しは「名前が登録された順」に展開される。A が B を呼び、
//   B が A より後に登録されていて、B の中にさらに呼び出しがあると、A に入る B の中身の呼び出しは展開されない。
// ============================================================
import { detectCallCycles } from "../model/funcs";
import type { SvgDocument } from "../model/document";
import type { DocIndex } from "./analyze";
import { makeIssue } from "./codes";
import type { Issue } from "./types";

/** 循環と展開の順の確認 */
export function detectCycles(doc: SvgDocument, index: DocIndex): Issue[] {
    const out: Issue[] = [];
    const { registered } = index.funcs;

    // 循環（model の detectCallCycles を使う。関数ごとに1件）
    const reported = new Set<string>();
    for (const cyc of detectCallCycles(doc)) {
        const chain = [...cyc, cyc[0]].join(" → ");
        for (const name of cyc) {
            const entry = registered.get(name);
            if (!entry || reported.has(name)) continue;
            reported.add(name);
            out.push(
                makeIssue(
                    doc.idOf(entry.def),
                    "func-cycle",
                    `関数の呼び出しが循環している（${chain}）。エンジンは1段だけ展開し、その先の呼び出しは描かれない。循環しないように関数を分ける。`,
                    { attr: "lcd-funcDef" },
                ),
            );
        }
    }

    // 展開の順
    for (const a of Array.from(registered.values())) {
        for (const top of a.content) {
            const calls = [top, ...Array.from(top.querySelectorAll("[lcd-funcCall]"))].filter((e) => e.hasAttribute("lcd-funcCall"));
            for (const call of calls) {
                const b = registered.get(call.getAttribute("lcd-funcCall") ?? "");
                if (!b || b.name === a.name || b.order < a.order) continue;
                // B の中身（展開前）に、登録された関数の呼び出しがあるか
                const nested = b.content.some((c) =>
                    [c, ...Array.from(c.querySelectorAll("[lcd-funcCall]"))].some(
                        (e) => e.hasAttribute("lcd-funcCall") && registered.has(e.getAttribute("lcd-funcCall") ?? ""),
                    ),
                );
                if (!nested) continue;
                out.push(
                    makeIssue(
                        doc.idOf(call),
                        "func-nested-order",
                        `関数「${b.name}」は「${a.name}」より後に定義されていて、中でさらに別の関数を呼んでいる。エンジンは定義の順に展開するので、「${a.name}」の中に入る「${b.name}」の中の呼び出しは展開されない（描かれない）。「${b.name}」の定義を「${a.name}」より前へ移す。`,
                        { attr: "lcd-funcCall" },
                    ),
                );
            }
        }
    }
    return out;
}
