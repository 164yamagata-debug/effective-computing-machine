import { test } from "node:test";
import assert from "node:assert/strict";
import { resultText, compareText, keyPoints, lineUrl, mailUrl, detailSections, imageFileName, splitPages } from "../public/share.js";
import { I18N } from "../public/i18n.js";
import { demoResult } from "../lib/demo.js";

const L = I18N.ja;

test("result text has product, score, key points and disclaimer", () => {
  const text = resultText(demoResult("ja"), L);
  assert.match(text, /^【ミエール】Whitening Night Cream/);
  assert.match(text, /ミエールスコア：\d+点（[A-E]） \/ 総合判定/);
  assert.match(text, /総合判定：要注意/);
  assert.match(text, /・\[注意\] ハイドロキノン：濃度表示なし/);
  assert.ok(text.endsWith(`※${L.disclaimer}`));
});

test("key points: most serious first, rule hits not duplicated", () => {
  const r = {
    ingredients: [
      { original: "A", english: "A", name: "A", level: "caution", note: "" },
      { original: "Mercury", english: "Mercury", name: "水銀", level: "danger", note: "" },
      { original: "W", english: "W", name: "W", level: "safe", note: "" },
    ],
    rule_hits: [{ matched: "Mercury", level: "danger", message: "禁止" }],
    interactions: [{ substance: "B", with_what: "ワルファリン", level: "warning", detail: "" }],
  };
  assert.deepEqual(keyPoints(r, L).map((k) => k.title), ["水銀", "B × ワルファリン", "A"]);
});

test("clean result says there are no major concerns", () => {
  const r = { readable: true, product: { name: "X" }, overall: { level: "safe", summary: "" }, ingredients: [{ original: "w", english: "w", name: "w", level: "safe" }] };
  assert.match(resultText(r, L), /・大きな注意点はありません/);
});

test("compare text lists each product with price per day", () => {
  const entries = [
    { id: "1", price: "3000", result: demoResult("ja") },
    { id: "2", price: "", result: { ...demoResult("ja"), allergens: [{ name: "乳" }] } },
  ];
  const text = compareText(entries, L, (e) => (e.id === "1" ? 100 : null));
  assert.match(text, /2商品の比較/);
  assert.match(text, /1\. Whitening/);
  assert.match(text, /1日あたり ¥100/);
  assert.match(text, /アレルギー物質 1/);
});

test("share urls are encoded", () => {
  assert.equal(lineUrl("a b\n&"), "https://line.me/R/share?text=a%20b%0A%26");
  assert.equal(mailUrl("件名", "x"), "mailto:?subject=%E4%BB%B6%E5%90%8D&body=x");
});

test("image details include every ingredient, cautions and facts", () => {
  const r = demoResult("ja");
  const { facts, sections } = detailSections(r, L);
  const ing = sections.find((s) => s.title.startsWith(L.ingredients));
  assert.equal(ing.rows.length + ing.compact.length, r.ingredients.length);
  assert.ok(ing.rows.some((x) => x.title === "ハイドロキノン" && x.text.includes("濃度表示なし")));
  assert.equal(sections.find((s) => s.title === L.cautions).rows.length, 2);
  assert.ok(facts.some(([k]) => k === L.origin));
  assert.ok(!sections.some((s) => s.title === L.allergens)); // empty sections are left out
});

test("image file name is safe and dated", () => {
  assert.equal(imageFileName("ミエール", 'A/B: "C"', new Date(2026, 11, 5)), "ミエール_A B C_2026-12-05.png");
});

test("pages cover the whole card, cut at block gaps first, then lines, then at full height", () => {
  assert.deepEqual(splitPages(500, 1000), [{ top: 0, bottom: 500 }]);
  const pages = splitPages(3600, 1000, [300, 900, 1100], [950, 1800, 1890]);
  assert.deepEqual(pages, [
    { top: 0, bottom: 900 }, // the block gap, not the later line gap
    { top: 900, bottom: 1890 }, // the only block gap is too early: use a line gap
    { top: 1890, bottom: 2890 }, // nothing to cut at
    { top: 2890, bottom: 3600 },
  ]);
});
