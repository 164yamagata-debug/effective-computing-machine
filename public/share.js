// Sharing a result with other people. The server runs on the user's own computer and the
// history lives only in this browser, so we hand over the result itself: as plain text
// (LINE / mail / copy) or as a PNG card. Over http://192.168.x.x the Web Share and
// Clipboard APIs are unavailable (they need a secure context), so nothing here depends on them.
import { computeScore } from "./score.js";

const SHARE_RANK = { safe: 0, low: 1, unknown: 1, caution: 2, warning: 3, danger: 4 };
const isSerious = (level) => SHARE_RANK[level] >= 2;

/** The most important points of a result, most serious first. */
export function keyPoints(r, L, max = 4) {
  const points = [];
  const seen = new Set();
  for (const h of r.rule_hits ?? []) {
    seen.add(h.matched);
    // Show the ingredient's translated name when the rule matched one.
    const ing = (r.ingredients ?? []).find((i) => [i.original, i.english, i.name].includes(h.matched));
    points.push({ level: h.level, title: ing?.name || h.matched, detail: h.message });
  }
  for (const i of r.ingredients ?? []) {
    if (!isSerious(i.level) || [i.original, i.english, i.name].some((s) => seen.has(s))) continue;
    points.push({ level: i.level, title: i.name || i.original, detail: i.note });
  }
  for (const n of r.intake ?? []) {
    if (isSerious(n.level)) points.push({ level: n.level, title: `${n.nutrient} ${n.amount}`.trim(), detail: n.detail });
  }
  for (const n of r.interactions ?? []) {
    if (isSerious(n.level)) points.push({ level: n.level, title: `${n.substance} × ${n.with_what}`, detail: n.detail });
  }
  if (r.claims_problem === true) points.push({ level: "caution", title: L.claims, detail: r.claims_check });
  // Stable sort keeps the original order (rule hits first) within a level.
  return points.sort((a, b) => (SHARE_RANK[b.level] ?? 0) - (SHARE_RANK[a.level] ?? 0)).slice(0, max);
}

const scoreLine = (sc, L) => (sc.score === null ? "—" : L.scoreText.replace("{score}", sc.score).replace("{grade}", sc.grade));

/** Plain-text summary of one result, for LINE / mail / copy. */
export function resultText(r, L) {
  const p = r.product ?? {};
  const sc = computeScore(r);
  const meta = [p.brand, L.categories[p.category], p.origin_country].filter((s) => s && s !== "unknown").join(" · ");
  const lines = [`【${L.appName}】${p.name ?? ""}`];
  if (meta) lines.push(meta);
  lines.push(`${L.scoreTitle}${L.colon}${scoreLine(sc, L)} / ${L.overall}${L.colon}${L.levels[r.overall?.level] ?? "—"}`);
  if (r.overall?.summary) lines.push("", r.overall.summary);
  const pts = keyPoints(r, L, 5);
  lines.push("", `■ ${L.keyPoints}`);
  if (pts.length) for (const k of pts) lines.push(`・[${L.levels[k.level] ?? k.level}] ${k.title}${k.detail ? `${L.colon}${k.detail}` : ""}`);
  else lines.push(`・${L.noKeyPoints}`);
  if (r.allergens?.length) lines.push("", `■ ${L.allergens}${L.colon}${r.allergens.map((a) => a.name).join(L.colon === "：" ? "、" : ", ")}`);
  lines.push("", `※${L.disclaimer}`);
  return lines.join("\n");
}

function alertCounts(r) {
  return {
    ingredients: (r.ingredients ?? []).filter((i) => isSerious(i.level)).length,
    allergens: r.allergens?.length ?? 0,
    interactions: r.interactions?.length ?? 0,
  };
}

function alertText(r, L) {
  const c = alertCounts(r);
  const parts = [
    [c.ingredients, L.alertIngredients],
    [c.allergens, L.allergens],
    [c.interactions, L.alertInteractions],
  ].filter(([n]) => n > 0).map(([n, label]) => `${label} ${n}`);
  return parts.length ? parts.join(" / ") : L.noAlerts;
}

/** Plain-text summary of a comparison (entries are history entries). */
export function compareText(entries, L, pricePerDay = () => null) {
  const lines = [`【${L.appName}】${L.compareHeading.replace("{n}", entries.length)}`, ""];
  entries.forEach((e, idx) => {
    const r = e.result;
    const ppd = pricePerDay(e);
    lines.push(`${idx + 1}. ${r.product?.name ?? ""}`);
    lines.push(`   ${L.scoreTitle}${L.colon}${scoreLine(computeScore(r), L)} / ${L.overall}${L.colon}${L.levels[r.overall?.level] ?? "—"}`);
    lines.push(`   ${alertText(r, L)}${ppd ? ` / ${L.perDay} ¥${ppd.toLocaleString()}` : ""}`);
  });
  lines.push("", `※${L.disclaimer}`);
  return lines.join("\n");
}

export const lineUrl = (text) => `https://line.me/R/share?text=${encodeURIComponent(text)}`;
export const mailUrl = (subject, body) => `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

/** Copy without the Clipboard API (works over plain http). Returns true on success. */
export function copyText(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand("copy"); } catch {}
  ta.remove();
  return ok;
}

// ---------- image cards ----------
// Shared images always use the light palette so they look the same for everyone.
const C = {
  bg: "#f6f7f5", card: "#ffffff", text: "#1c2321", muted: "#5d6b67", line: "#e2e6e3", accent: "#0f766e",
  safe: "#15803d", low: "#4d7c0f", caution: "#b45309", warning: "#c2410c", danger: "#b91c1c", unknown: "#6b7280",
};
const GRADE_COLOR = { A: C.safe, B: C.low, C: C.caution, D: C.warning, E: C.danger };
const FONT = `-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Noto Sans CJK JP", "PingFang SC", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;
const W = 1080;
const PAD = 64;

const font = (size, weight = 400) => `${weight} ${size}px ${FONT}`;

// CJK and Hangul break between any two characters; other scripts break at spaces.
const TOKEN = /[　-ヿ㐀-鿿가-힯＀-￯]|[^\s　-ヿ㐀-鿿가-힯＀-￯]+|\s+/g;

function wrap(ctx, text, width, maxLines) {
  const lines = [];
  let line = "";
  for (const tok of String(text ?? "").replace(/\s*\n\s*/g, " ").match(TOKEN) ?? []) {
    const next = line + tok;
    // Closing punctuation never starts a line; it hangs slightly past the edge instead.
    if (ctx.measureText(next).width <= width || !line.trim() || /^[、。，．」』）】！？]$/.test(tok)) {
      line = next;
      continue;
    }
    lines.push(line.trimEnd());
    line = tok.trimStart();
  }
  if (line.trim()) lines.push(line.trimEnd());
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (last && ctx.measureText(`${last}…`).width > width) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last}…`;
  }
  return lines;
}

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
}

function drawThumb(ctx, img, x, y, size) {
  ctx.save();
  roundRect(ctx, x, y, size, size, 24);
  ctx.fillStyle = C.line;
  ctx.fill();
  if (img) {
    ctx.clip();
    const s = Math.max(size / img.width, size / img.height);
    ctx.drawImage(img, x + (size - img.width * s) / 2, y + (size - img.height * s) / 2, img.width * s, img.height * s);
  }
  ctx.restore();
}

function pill(ctx, text, x, y, color, size = 28) {
  ctx.font = font(size, 700);
  const w = ctx.measureText(text).width + size * 1.1;
  const h = size * 1.6;
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + size * 0.55, y + h / 2 + 1);
  ctx.textBaseline = "alphabetic";
  return w;
}

function header(ctx, L, dateText) {
  ctx.fillStyle = C.accent;
  ctx.fillRect(0, 0, W, 120);
  ctx.fillStyle = "#fff";
  ctx.font = font(44, 800);
  ctx.fillText(L.appName, PAD, 78);
  const nameW = ctx.measureText(L.appName).width;
  ctx.font = font(26, 600);
  ctx.globalAlpha = 0.8;
  ctx.fillText("Mieru", PAD + nameW + 14, 76);
  ctx.textAlign = "right";
  ctx.fillText(dateText, W - PAD, 76);
  ctx.textAlign = "left";
  ctx.globalAlpha = 1;
}

function footer(ctx, L, y) {
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();
  ctx.font = font(24);
  ctx.fillStyle = C.muted;
  let yy = y + 44;
  for (const l of wrap(ctx, L.disclaimer, W - PAD * 2, 3)) {
    ctx.fillText(l, PAD, yy);
    yy += 36;
  }
  ctx.font = font(24, 700);
  ctx.fillStyle = C.accent;
  ctx.textAlign = "right";
  ctx.fillText(L.madeWith, W - PAD, yy + 12);
  ctx.textAlign = "left";
  return yy + 48;
}

// Draws twice: first on a scratch canvas to find the height, then for real.
async function render(draw) {
  const scratch = document.createElement("canvas").getContext("2d");
  const height = Math.ceil(await draw(scratch));
  // iOS Safari refuses canvases above ~16.7 million pixels, so very long cards are scaled down.
  const scale = Math.min(1, Math.sqrt(16_000_000 / (W * height)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(W * scale);
  canvas.height = Math.floor(height * scale);
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, height + 2);
  // Places where the card may be cut into pages: between blocks, or (weak) between lines of text.
  ctx.breaks = [];
  ctx.weakBreaks = [];
  await draw(ctx);
  canvas.breaks = ctx.breaks.map((v) => v * scale);
  canvas.weakBreaks = ctx.weakBreaks.map((v) => v * scale);
  return canvas;
}

/**
 * Cuts a card of the given height into pages no taller than pageH. Prefers the last gap between
 * blocks; when that would leave the page under half full, the last gap between lines; else pageH.
 */
export function splitPages(height, pageH, breaks = [], weakBreaks = []) {
  const pages = [];
  let top = 0;
  while (height - top > pageH) {
    const last = (list, from) => Math.max(...list.filter((v) => v > from && v <= top + pageH), -1);
    const strong = last(breaks, top + pageH / 2);
    const weak = last(weakBreaks, top + pageH / 2);
    const bottom = strong > 0 ? strong : weak > 0 ? weak : top + pageH;
    pages.push({ top, bottom });
    top = bottom;
  }
  pages.push({ top, bottom: height });
  return pages;
}

/** One page of a card as its own canvas, padded to the full page height. */
export function pageCanvas(canvas, { top, bottom }, pageH) {
  const page = document.createElement("canvas");
  page.width = canvas.width;
  page.height = Math.ceil(pageH);
  const ctx = page.getContext("2d");
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, page.width, page.height);
  ctx.drawImage(canvas, 0, top, canvas.width, bottom - top, 0, 0, canvas.width, bottom - top);
  return page;
}

const dateLabel = (lang, date) => new Date(date ?? Date.now()).toLocaleDateString(lang, { year: "numeric", month: "short", day: "numeric" });

/**
 * Everything the result screen shows, as plain data for the image: titled sections in the
 * same order as the screen. Rows have a level (colored label), a title, a side note and text.
 */
export function detailSections(r, L) {
  const p = r.product ?? {};
  const known = (s) => (s && s !== "unknown" ? s : "");
  const days = r.supply?.days > 0 ? L.daysUnit.replace("{n}", r.supply.days) : "";
  const facts = [
    [L.brand, known(p.brand)],
    [L.category, L.categories[p.category] ?? known(p.category)],
    [L.origin, known(p.origin_country)],
    [L.labelLang, (p.label_languages ?? []).join(", ")],
    [L.supply, [r.supply?.per_day, days].filter(Boolean).join(" / ")],
    [L.confidence, L.conf[r.confidence] ?? ""],
  ].filter(([, v]) => v);

  const fl = r.food_label;
  const isFood = fl && fl.type && fl.type !== "not_food";
  const ingredients = r.ingredients ?? [];
  const ingTitle = (i) => i.name || i.original;
  // Ingredients with something to say get a full row; the rest are listed compactly.
  const needsRow = (i) => i.level !== "safe" && (isSerious(i.level) || i.note);
  const byLevel = (a, b) => (SHARE_RANK[b.level] ?? 0) - (SHARE_RANK[a.level] ?? 0);

  const sections = [
    { title: L.ruleHits, rows: (r.rule_hits ?? []).map((h) => ({ level: h.level, title: h.matched, text: h.message })) },
    {
      title: L.labelType,
      rows: isFood
        ? [{ title: L.labelTypes[fl.type] ?? fl.type, side: fl.notification_number ? `${L.notifNo}${L.colon}${fl.notification_number}` : "", text: fl.explanation }]
        : [],
    },
    { title: L.allergens, rows: (r.allergens ?? []).map((a) => ({ title: a.name, side: [L.allergenKinds[a.kind], a.source].filter(Boolean).join(" · ") })) },
    { title: L.interactions, rows: (r.interactions ?? []).map((n) => ({ level: n.level, title: `${n.substance} × ${n.with_what}`, text: n.detail })) },
    { title: L.intake, rows: (r.intake ?? []).map((n) => ({ level: n.level, title: n.nutrient, side: n.amount, text: n.detail })) },
    { title: L.japanNotes, rows: (r.japan_notes ?? []).map((n) => ({ level: n.level, title: n.title, text: n.detail })) },
    { title: L.cautions, rows: (r.cautions ?? []).map((c) => ({ title: c.title, side: c.who, text: c.detail })) },
    {
      title: ingredients.length ? `${L.ingredients} (${ingredients.length})` : L.ingredients,
      rows: ingredients.filter(needsRow).sort(byLevel).map((i) => ({
        level: i.level,
        title: ingTitle(i),
        side: [i.original !== ingTitle(i) ? i.original : "", i.purpose].filter(Boolean).join(" · "),
        text: i.note,
      })),
      compact: ingredients.filter((i) => !needsRow(i)).map((i) => ({ level: i.level, title: ingTitle(i), side: i.purpose })),
    },
    { title: L.claims, rows: r.claims_check ? [{ text: r.claims_check }] : [] },
    { title: L.missing, rows: r.missing ? [{ text: r.missing }] : [] },
  ].filter((s) => s.rows.length || s.compact?.length);
  return { facts, sections };
}

const IN = 36; // inner padding of a white card
const INNER_W = W - PAD * 2 - IN * 2;

// Draws wrapped text and returns the y below it.
function textBlock(ctx, text, x, y, width, size, { color = C.text, weight = 400, maxLines = 99, leading = 1.45, onLine } = {}) {
  if (!text) return y;
  ctx.font = font(size, weight);
  ctx.fillStyle = color;
  for (const l of wrap(ctx, text, width, maxLines)) {
    ctx.fillText(l, x, y + size);
    y += size * leading;
    onLine?.(y);
  }
  return y;
}

// A white card whose height follows its content: measured on a scratch context first.
function cardBox(ctx, y, drawContent) {
  const scratch = document.createElement("canvas").getContext("2d");
  const h = drawContent(scratch, y + IN) + IN - y;
  ctx.breaks?.push(y - 12);
  roundRect(ctx, PAD, y, W - PAD * 2, h, 28);
  ctx.fillStyle = C.card;
  ctx.fill();
  drawContent(ctx, y + IN);
  return y + h + 24;
}

function drawRow(ctx, row, y, L) {
  const x = PAD + IN;
  const gap = (v) => { ctx.weakBreaks?.push(v); return v; };
  if (row.title) {
    const lw = row.level ? pill(ctx, L.levels[row.level] ?? row.level, x, y, C[row.level] ?? C.unknown, 22) + 16 : 0;
    y = Math.max(textBlock(ctx, row.title, x + lw, y, INNER_W - lw, 30, { weight: 700 }), y + (lw ? 40 : 0));
  }
  y = textBlock(ctx, row.side, x, y + 2, INNER_W, 24, { color: C.muted });
  return textBlock(ctx, row.text, x, y + 2, INNER_W, 27, { onLine: gap });
}

function drawSection(ctx, sec, y, L) {
  const x = PAD + IN;
  y = textBlock(ctx, sec.title, x, y, INNER_W, 32, { weight: 800, color: C.accent }) + 12;
  sec.rows.forEach((row, i) => {
    if (i) {
      ctx.fillStyle = C.line;
      ctx.fillRect(x, y + 14, INNER_W, 2);
      ctx.breaks?.push(y + 15);
      y += 32;
    }
    y = drawRow(ctx, row, y, L);
  });
  if (sec.compact?.length) {
    if (sec.rows.length) y += 24;
    const gap = 28;
    const colW = (INNER_W - gap) / 2;
    for (let i = 0; i < sec.compact.length; i += 2) {
      let bottom = y;
      sec.compact.slice(i, i + 2).forEach((c, col) => {
        const cx = x + col * (colW + gap);
        ctx.fillStyle = C[c.level] ?? C.unknown;
        ctx.beginPath();
        ctx.arc(cx + 8, y + 17, 8, 0, Math.PI * 2);
        ctx.fill();
        let yy = textBlock(ctx, c.title, cx + 28, y, colW - 28, 26, { weight: 600, maxLines: 2 });
        yy = textBlock(ctx, c.side, cx + 28, yy, colW - 28, 22, { color: C.muted, maxLines: 2 });
        bottom = Math.max(bottom, yy);
      });
      y = bottom + 14;
      ctx.weakBreaks?.push(y - 4);
    }
  }
  return y;
}

/** PNG card for one result, with the same details as the result screen. Returns a canvas. */
export async function resultCard(r, thumb, L, lang, date) {
  const img = await loadImage(thumb);
  const sc = computeScore(r);
  const { facts, sections } = detailSections(r, L);

  return render((ctx) => {
    header(ctx, L, dateLabel(lang, date));

    // Product: photo, name and facts
    let y = 160;
    const thumbSize = 260;
    drawThumb(ctx, img, PAD, y, thumbSize);
    const tx = PAD + thumbSize + 36;
    const tw = W - PAD - tx;
    let ty = textBlock(ctx, r.product?.name, tx, y, tw, 40, { weight: 800, maxLines: 5, leading: 1.35 }) + 12;
    for (const [k, v] of facts) {
      ctx.font = font(24, 600);
      const kw = Math.min(ctx.measureText(k).width + 20, tw * 0.45);
      textBlock(ctx, k, tx, ty, kw, 24, { color: C.muted, weight: 600, maxLines: 1 });
      ty = textBlock(ctx, v, tx + kw, ty, tw - kw, 24, { maxLines: 3 }) + 4;
    }
    y = Math.max(y + thumbSize, ty) + 32;

    // Score, what lowered it, and the overall verdict
    y = cardBox(ctx, y, (c, top) => {
      const cx = PAD + IN + 100;
      const cy = top + 100;
      const gc = GRADE_COLOR[sc.grade] ?? C.unknown;
      c.lineWidth = 22;
      c.lineCap = "round";
      c.strokeStyle = C.line;
      c.beginPath();
      c.arc(cx, cy, 88, 0, Math.PI * 2);
      c.stroke();
      if (sc.score) {
        c.strokeStyle = gc;
        c.beginPath();
        c.arc(cx, cy, 88, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * sc.score) / 100);
        c.stroke();
      }
      c.textAlign = "center";
      c.fillStyle = C.text;
      c.font = font(64, 800);
      c.fillText(sc.score ?? "—", cx, cy + 14);
      c.fillStyle = gc;
      c.font = font(30, 800);
      c.fillText(sc.grade ?? "", cx, cy + 56);
      c.textAlign = "left";

      const sx = cx + 100 + 40;
      const sw = W - PAD - IN - sx;
      let sy = textBlock(c, L.scoreTitle, sx, top, sw, 26, { color: C.muted, weight: 600 });
      sy = textBlock(c, sc.score === null ? L.scoreNone : L.gradeDesc[sc.grade], sx, sy, sw, 34, { weight: 700 }) + 8;
      const level = r.overall?.level ?? "unknown";
      pill(c, `${L.overall}${L.colon}${L.levels[level] ?? level}`, sx, sy, C[level] ?? C.unknown, 26);
      sy += 60;
      for (const d of sc.deductions.slice(0, 8)) {
        const pts = `−${d.points}`;
        c.font = font(25, 700);
        const pw = c.measureText(pts).width;
        c.fillStyle = C[d.level] ?? C.unknown;
        c.fillText(pts, sx + sw - pw, sy + 25);
        sy = textBlock(c, d.label === "claims" ? L.claims : d.label, sx, sy, sw - pw - 20, 25, { maxLines: 1 });
      }
      if (sc.deductions.length > 8) sy = textBlock(c, `+${sc.deductions.length - 8}`, sx, sy, sw, 25, { color: C.muted });
      const bottom = Math.max(sy, top + 210);
      return r.overall?.summary ? textBlock(c, r.overall.summary, PAD + IN, bottom + 16, INNER_W, 30, { leading: 1.5 }) : bottom;
    });

    for (const sec of sections) y = cardBox(ctx, y, (c, top) => drawSection(c, sec, top, L));
    return footer(ctx, L, y + 16);
  });
}

/** PNG card for a comparison of 2-4 history entries. Returns a canvas. */
export async function compareCard(entries, L, lang, pricePerDay = () => null) {
  const imgs = await Promise.all(entries.map((e) => loadImage(e.thumb)));
  return render((ctx) => {
    header(ctx, L, dateLabel(lang));
    let y = 200;
    ctx.fillStyle = C.text;
    ctx.font = font(44, 800);
    ctx.fillText(L.compareHeading.replace("{n}", entries.length), PAD, y);
    y += 40;

    entries.forEach((e, idx) => {
      const r = e.result;
      const sc = computeScore(r);
      const points = keyPoints(r, L, 5);
      const facts = [
        [L.supply, [r.supply?.per_day, r.supply?.days > 0 ? L.daysUnit.replace("{n}", r.supply.days) : ""].filter(Boolean).join(" / ")],
        [L.allergens, (r.allergens ?? []).map((a) => a.name).join(", ")],
      ].filter(([, v]) => v);
      const details = (c, top) => {
        let yy = textBlock(c, r.overall?.summary, PAD + IN, top, INNER_W, 26) + 12;
        for (const [k, v] of facts) yy = textBlock(c, `${k}${L.colon}${v}`, PAD + IN, yy, INNER_W, 25, { color: C.muted }) + 4;
        for (const k of points) yy = drawRow(c, { level: k.level, title: k.title, text: k.detail }, yy + 14, L);
        return yy;
      };
      const rowH = details(document.createElement("canvas").getContext("2d"), y + 250) + IN - y;
      if (idx) ctx.breaks?.push(y - 12);
      roundRect(ctx, PAD, y, W - PAD * 2, rowH, 28);
      ctx.fillStyle = C.card;
      ctx.fill();
      details(ctx, y + 250);
      drawThumb(ctx, imgs[idx], PAD + 24, y + 40, 180);

      // Score box on the right
      const bw = 150;
      const bx = W - PAD - 24 - bw;
      const gc = GRADE_COLOR[sc.grade] ?? C.unknown;
      roundRect(ctx, bx, y + 55, bw, 150, 24);
      ctx.fillStyle = gc;
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.font = font(60, 800);
      ctx.fillText(sc.score ?? "—", bx + bw / 2, y + 138);
      ctx.font = font(30, 800);
      ctx.fillText(sc.grade ?? "", bx + bw / 2, y + 182);
      ctx.textAlign = "left";

      const tx = PAD + 24 + 180 + 30;
      const tw = bx - 24 - tx;
      ctx.fillStyle = C.text;
      ctx.font = font(34, 800);
      let ty = y + 70;
      for (const l of wrap(ctx, `${idx + 1}. ${r.product?.name ?? ""}`, tw, 2)) {
        ctx.fillText(l, tx, ty);
        ty += 44;
      }
      const level = r.overall?.level ?? "unknown";
      const pillY = Math.max(ty - 10, y + 100);
      pill(ctx, `${L.overall}${L.colon}${L.levels[level] ?? level}`, tx, pillY, C[level] ?? C.unknown, 24);
      const ppd = pricePerDay(e);
      ctx.fillStyle = C.muted;
      ctx.font = font(26);
      const [alerts] = wrap(ctx, `${alertText(r, L)}${ppd ? ` · ${L.perDay} ¥${ppd.toLocaleString()}` : ""}`, tw, 1);
      ctx.fillText(alerts ?? "", tx, pillY + 38 + 40);
      y += rowH + 24;
    });

    return footer(ctx, L, y + 16);
  });
}

/** File name for a saved image, e.g. "ミエール_商品名_2026-12-15.png". */
export function imageFileName(appName, name, date) {
  const d = new Date(date ?? Date.now());
  const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  const clean = [...String(name ?? "").replace(/[\\/:*?"<>|\p{C}]/gu, " ").replace(/\s+/g, " ").trim()].slice(0, 40).join("").trim();
  return `${[appName, clean, day].filter(Boolean).join("_")}.png`;
}

/** canvas → PNG File (for the Web Share API, where available). */
export function canvasFile(canvas, name = "mieru.png") {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b ? new File([b], name, { type: "image/png" }) : null), "image/png"));
}
