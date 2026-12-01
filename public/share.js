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
    if (ctx.measureText(next).width <= width || !line.trim()) {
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
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = height;
  await draw(canvas.getContext("2d"));
  return canvas;
}

const today = (lang) => new Date().toLocaleDateString(lang, { year: "numeric", month: "short", day: "numeric" });

/** PNG card for one result. Returns a canvas. */
export async function resultCard(r, thumb, L, lang) {
  const img = await loadImage(thumb);
  const sc = computeScore(r);
  const p = r.product ?? {};
  const pts = keyPoints(r, L, 4);

  return render((ctx) => {
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, 4000);
    header(ctx, L, today(lang));

    // Product
    let y = 170;
    const thumbSize = 220;
    drawThumb(ctx, img, PAD, y, thumbSize);
    const tx = PAD + thumbSize + 40;
    const tw = W - PAD - tx;
    ctx.fillStyle = C.text;
    ctx.font = font(44, 800);
    let ty = y + 50;
    for (const l of wrap(ctx, p.name, tw, 3)) {
      ctx.fillText(l, tx, ty);
      ty += 58;
    }
    ctx.font = font(28);
    ctx.fillStyle = C.muted;
    const meta = [p.brand, L.categories[p.category], p.origin_country].filter((s) => s && s !== "unknown").join(" · ");
    for (const l of wrap(ctx, meta, tw, 2)) {
      ctx.fillText(l, tx, ty + 4);
      ty += 40;
    }
    y = Math.max(y + thumbSize, ty) + 40;

    // Score
    const cardH = 260;
    roundRect(ctx, PAD, y, W - PAD * 2, cardH, 28);
    ctx.fillStyle = C.card;
    ctx.fill();
    const cx = PAD + 40 + 90;
    const cy = y + cardH / 2;
    const gc = GRADE_COLOR[sc.grade] ?? C.unknown;
    ctx.lineWidth = 22;
    ctx.lineCap = "round";
    ctx.strokeStyle = C.line;
    ctx.beginPath();
    ctx.arc(cx, cy, 90, 0, Math.PI * 2);
    ctx.stroke();
    if (sc.score) {
      ctx.strokeStyle = gc;
      ctx.beginPath();
      ctx.arc(cx, cy, 90, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * sc.score) / 100);
      ctx.stroke();
    }
    ctx.textAlign = "center";
    ctx.fillStyle = C.text;
    ctx.font = font(64, 800);
    ctx.fillText(sc.score ?? "—", cx, cy + 14);
    ctx.fillStyle = gc;
    ctx.font = font(30, 800);
    ctx.fillText(sc.grade ?? "", cx, cy + 56);
    ctx.textAlign = "left";
    const sx = cx + 90 + 50;
    const sw = W - PAD - 40 - sx;
    ctx.fillStyle = C.muted;
    ctx.font = font(28, 600);
    ctx.fillText(L.scoreTitle, sx, y + 64);
    ctx.fillStyle = C.text;
    ctx.font = font(34, 700);
    let sy = y + 112;
    for (const l of wrap(ctx, sc.score === null ? L.scoreNone : L.gradeDesc[sc.grade], sw, 2)) {
      ctx.fillText(l, sx, sy);
      sy += 46;
    }
    const level = r.overall?.level ?? "unknown";
    pill(ctx, `${L.overall}${L.colon}${L.levels[level] ?? level}`, sx, Math.min(sy, y + cardH - 76), C[level] ?? C.unknown);
    y += cardH + 48;

    // Summary
    ctx.fillStyle = C.text;
    ctx.font = font(32);
    for (const l of wrap(ctx, r.overall?.summary, W - PAD * 2, 5)) {
      ctx.fillText(l, PAD, y + 30);
      y += 48;
    }
    y += 40;

    // Key points
    ctx.font = font(32, 800);
    ctx.fillStyle = C.text;
    ctx.fillText(L.keyPoints, PAD, y + 30);
    y += 60;
    if (!pts.length) {
      ctx.font = font(30);
      ctx.fillStyle = C.muted;
      ctx.fillText(L.noKeyPoints, PAD, y + 30);
      y += 60;
    }
    for (const k of pts) {
      const color = C[k.level] ?? C.unknown;
      const label = L.levels[k.level] ?? k.level;
      const lw = pill(ctx, label, PAD, y, color, 24);
      ctx.fillStyle = C.text;
      ctx.font = font(32, 700);
      const [title] = wrap(ctx, k.title, W - PAD * 2 - lw - 20, 1);
      ctx.fillText(title ?? "", PAD + lw + 20, y + 30);
      y += 52;
      if (k.detail) {
        ctx.fillStyle = C.muted;
        ctx.font = font(26);
        for (const l of wrap(ctx, k.detail, W - PAD * 2, 2)) {
          ctx.fillText(l, PAD, y + 26);
          y += 38;
        }
      }
      y += 22;
    }

    // Allergens
    if (r.allergens?.length) {
      y += 10;
      ctx.font = font(30, 800);
      ctx.fillStyle = C.text;
      ctx.fillText(L.allergens, PAD, y + 30);
      y += 50;
      ctx.font = font(30);
      for (const l of wrap(ctx, r.allergens.map((a) => a.name).join(L.colon === "：" ? "、" : ", "), W - PAD * 2, 2)) {
        ctx.fillText(l, PAD, y + 30);
        y += 44;
      }
      y += 20;
    }

    return footer(ctx, L, y + 20);
  });
}

/** PNG card for a comparison of 2-4 history entries. Returns a canvas. */
export async function compareCard(entries, L, lang, pricePerDay = () => null) {
  const imgs = await Promise.all(entries.map((e) => loadImage(e.thumb)));
  return render((ctx) => {
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, 4000);
    header(ctx, L, today(lang));
    let y = 200;
    ctx.fillStyle = C.text;
    ctx.font = font(44, 800);
    ctx.fillText(L.compareHeading.replace("{n}", entries.length), PAD, y);
    y += 40;

    entries.forEach((e, idx) => {
      const r = e.result;
      const sc = computeScore(r);
      const rowH = 260;
      roundRect(ctx, PAD, y, W - PAD * 2, rowH, 28);
      ctx.fillStyle = C.card;
      ctx.fill();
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

/** canvas → PNG File (for the Web Share API, where available). */
export function canvasFile(canvas, name = "mieru.png") {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b ? new File([b], name, { type: "image/png" }) : null), "image/png"));
}
