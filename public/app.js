import { I18N } from "./i18n.js";
import { loadHistory, addHistory, updateHistory, removeHistory, onHistoryChange } from "./store.js";
import { api } from "./api.js";
import { esc, renderCompareTable, renderAiCompare, pricePerDay } from "./compare.js";
import { computeScore } from "./score.js";
import { resultText, compareText, lineUrl, mailUrl, copyText, resultCard, compareCard, canvasFile, imageFileName, splitPages, pageCanvas } from "./share.js";

const MAX_SIDE = 1568; // longest edge sent to the server; keeps uploads small but text legible
const photos = [null, null, null, null];
let lang = loadLang();
let lastResult = null;
let lastThumb = "";
let lastDate; // when the shown result was analysed

const $ = (sel, root = document) => root.querySelector(sel);
const t = () => I18N[lang];

function loadLang() {
  try {
    const saved = localStorage.getItem("lang");
    if (saved && I18N[saved]) return saved;
  } catch {}
  const nav = (navigator.language || "ja").slice(0, 2);
  return I18N[nav] ? nav : "ja";
}

function applyLang() {
  document.documentElement.lang = lang;
  $("#lang").value = lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => (el.textContent = t()[el.dataset.i18n]));
  document.querySelectorAll("[data-i18n-aria]").forEach((el) => el.setAttribute("aria-label", t()[el.dataset.i18nAria]));
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => el.setAttribute("placeholder", t()[el.dataset.i18nPlaceholder]));
  if (lastResult && !$("#result").hidden) renderResult(lastResult);
  renderHistory();
  if (!$("#compare").hidden) renderCompare();
}

$("#lang").addEventListener("change", (e) => {
  lang = e.target.value;
  try { localStorage.setItem("lang", lang); } catch {}
  applyLang();
});

// ---------- photo slots ----------
document.querySelectorAll(".slot").forEach((slot) => {
  const idx = Number(slot.dataset.slot);
  const input = $("input", slot);
  const img = $("img", slot);
  const removeBtn = $(".remove", slot);

  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      photos[idx] = await resize(file);
      img.src = `data:${photos[idx].media_type};base64,${photos[idx].data}`;
      img.hidden = false;
      removeBtn.hidden = false;
      slot.classList.add("filled");
      hideError();
    } catch {
      showError(t().errors.bad_images);
    }
    input.value = "";
  });

  removeBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    photos[idx] = null;
    img.hidden = true;
    img.removeAttribute("src");
    removeBtn.hidden = true;
    slot.classList.remove("filled");
  });
});

async function resize(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  return { media_type: "image/jpeg", data: dataUrl.split(",")[1] };
}

// ---------- analyse ----------
$("#analyze").addEventListener("click", async () => {
  const images = photos.filter(Boolean);
  if (images.length === 0) return showError(t().needPhoto);
  hideError();
  $("#capture").hidden = true;
  $("#loading").hidden = false;
  try {
    const body = await api.analyze(images, lang);
    lastResult = body;
    lastThumb = await thumbnail(images[0]).catch(() => "");
    lastDate = Date.now();
    addHistory(body, lastThumb);
    renderResult(body, { saved: true });
  } catch (err) {
    $("#capture").hidden = false;
    showError(t().errors[err.message] || t().errors.default);
  } finally {
    $("#loading").hidden = true;
  }
});

function showError(msg) { const el = $("#error"); el.textContent = msg; el.hidden = false; }
function hideError() { $("#error").hidden = true; }

// ---------- render ----------
const badge = (level) => `<span class="badge lv-${esc(level)}">${esc(t().levels[level] ?? level)}</span>`;

function renderResult(r, { saved = false } = {}) {
  const L = t();
  const p = r.product;
  const section = (title, inner) => (inner ? `<section class="card"><h2>${esc(title)}</h2>${inner}</section>` : "");

  const ruleHits = r.rule_hits?.length
    ? `<ul class="flags">${r.rule_hits.map((h) => `<li>${badge(h.level)} <strong>${esc(h.matched)}</strong><p>${esc(h.message)}</p></li>`).join("")}</ul>`
    : "";
  const japan = r.japan_notes?.length
    ? `<ul class="flags">${r.japan_notes.map((n) => `<li>${badge(n.level)} <strong>${esc(n.title)}</strong><p>${esc(n.detail)}</p></li>`).join("")}</ul>`
    : "";
  const cautions = r.cautions?.length
    ? `<ul class="flags">${r.cautions.map((c) => `<li><strong>${esc(c.title)}</strong>${c.who ? ` <span class="who">${esc(c.who)}</span>` : ""}<p>${esc(c.detail)}</p></li>`).join("")}</ul>`
    : "";
  const ingredients = r.ingredients?.length
    ? `<ol class="ingredients">${r.ingredients
        .map(
          (i) => `<li class="ing lv-border-${esc(i.level)}">
            <div class="ing-head"><span class="dot lv-${esc(i.level)}" title="${esc(L.levels[i.level])}"></span>
              <span class="ing-name">${esc(i.name)}</span>${badge(i.level)}</div>
            <div class="ing-sub">${esc(i.original)}${i.english && i.english !== i.original ? ` · ${esc(i.english)}` : ""}</div>
            ${i.purpose ? `<div class="ing-purpose">${esc(i.purpose)}</div>` : ""}
            ${i.note ? `<div class="ing-note${["caution","warning","danger"].includes(i.level) ? " strong" : ""}">${esc(i.note)}</div>` : ""}
          </li>`
        )
        .join("")}</ol>`
    : "";

  const fl = r.food_label;
  const labelType =
    fl && fl.type !== "not_food"
      ? `<p><span class="pill">${esc(L.labelTypes[fl.type] ?? fl.type)}</span></p>
         ${fl.notification_number ? `<p class="small"><strong>${esc(L.notifNo)}:</strong> ${esc(fl.notification_number)}</p>` : ""}
         ${fl.explanation ? `<p>${esc(fl.explanation)}</p>` : ""}
         ${fl.type === "kinousei" ? `<p class="small muted">${esc(L.verifyHint)}</p>` : ""}`
      : "";
  const allergenList = r.allergens?.length
    ? `<ul class="chips">${r.allergens
        .map((a) => `<li class="chip ${a.kind === "mandatory" ? "chip-strong" : ""}" title="${esc(a.source)}">${esc(a.name)}<small>${esc(L.allergenKinds[a.kind] ?? "")}</small></li>`)
        .join("")}</ul>`
    : "";
  const intake = r.intake?.length
    ? `<ul class="flags">${r.intake.map((n) => `<li>${badge(n.level)} <strong>${esc(n.nutrient)}</strong> <span class="who">${esc(n.amount)}</span><p>${esc(n.detail)}</p></li>`).join("")}</ul>`
    : "";
  const interactions = r.interactions?.length
    ? `<ul class="flags">${r.interactions.map((n) => `<li>${badge(n.level)} <strong>${esc(n.substance)}</strong> × ${esc(n.with_what)}<p>${esc(n.detail)}</p></li>`).join("")}</ul>`
    : "";

  $("#result").innerHTML = `
    ${scoreCard(r, L)}
    <section class="card overall lv-bg-${esc(r.overall.level)}">
      <div class="overall-head"><span>${esc(L.overall)}</span>${badge(r.overall.level)}</div>
      <h2 class="product-name">${esc(p.name)}</h2>
      <p>${esc(r.overall.summary)}</p>
      <dl class="meta">
        <dt>${esc(L.brand)}</dt><dd>${esc(p.brand) || "—"}</dd>
        <dt>${esc(L.category)}</dt><dd>${esc(L.categories[p.category] ?? p.category)}</dd>
        <dt>${esc(L.origin)}</dt><dd>${esc(p.origin_country) || "—"}</dd>
        <dt>${esc(L.labelLang)}</dt><dd>${esc((p.label_languages || []).join(", ")) || "—"}</dd>
        <dt>${esc(L.confidence)}</dt><dd>${esc(L.conf[r.confidence] ?? r.confidence)}</dd>
      </dl>
    </section>
    ${section(L.ruleHits, ruleHits)}
    ${section(L.labelType, labelType)}
    ${section(L.allergens, allergenList)}
    ${section(L.interactions, interactions)}
    ${section(L.intake, intake)}
    ${section(L.japanNotes, japan)}
    ${section(L.cautions, cautions)}
    ${section(L.ingredients, ingredients)}
    ${section(L.claims, r.claims_check ? `<p>${esc(r.claims_check)}</p>` : "")}
    ${section(L.missing, r.missing ? `<p>${esc(r.missing)}</p>` : "")}
    ${shareBar(L.shareTitle)}
    ${saved ? `<p class="saved-note">${esc(L.savedNote)} <button type="button" class="link-btn" id="to-history">${esc(L.toHistory)}</button></p>` : ""}
    <p class="disclaimer">${esc(L.disclaimer)}</p>
    <button type="button" class="cta" id="again">${esc(L.again)}</button>
  `;
  $("#result").hidden = false;
  $("#again").addEventListener("click", reset);
  $("#to-history")?.addEventListener("click", () => showTab("history"));
  bindShare($("#result .share-bar"), {
    text: () => resultText(r, t()),
    subject: () => t().mailSubject.replace("{name}", r.product?.name ?? ""),
    image: () => resultCard(r, lastThumb, t(), lang, lastDate),
    fileName: () => imageFileName(t().appName, r.product?.name, lastDate),
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function reset() {
  lastResult = null;
  lastThumb = "";
  $("#result").hidden = true;
  $("#capture").hidden = false;
  document.querySelectorAll(".slot .remove").forEach((b) => b.hidden || b.click());
}

// ---------- score ----------
export function scoreRing(sc, size = 88) {
  const r = 40, c = 2 * Math.PI * r;
  const val = sc.score ?? 0;
  return `<svg class="ring grade-${sc.grade ?? "none"}" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">
    <circle cx="50" cy="50" r="${r}" class="ring-bg"/>
    <circle cx="50" cy="50" r="${r}" class="ring-fg" stroke-dasharray="${(c * val) / 100} ${c}" transform="rotate(-90 50 50)"/>
    <text x="50" y="50" class="ring-num">${sc.score ?? "—"}</text>
    <text x="50" y="70" class="ring-grade">${sc.grade ?? ""}</text></svg>`;
}

function scoreCard(r, L) {
  const sc = computeScore(r);
  const reasons = sc.deductions
    .slice(0, 6)
    .map((d) => `<li>${badge(d.level)} ${esc(d.label === "claims" ? L.claims : d.label)} <span class="minus">−${d.points}</span></li>`)
    .join("");
  return `<section class="card score-card">
    ${scoreRing(sc)}
    <div class="score-text">
      <div class="score-title">${esc(L.scoreTitle)}</div>
      <div class="score-desc">${esc(sc.score === null ? L.scoreNone : L.gradeDesc[sc.grade])}</div>
      ${reasons ? `<ul class="deductions">${reasons}</ul>` : sc.score === 100 ? `<p class="small muted">${esc(L.noDeductions)}</p>` : ""}
      <details class="small muted"><summary>${esc(L.scoreHow)}</summary><p>${esc(L.scoreHowText)}</p></details>
    </div>
  </section>`;
}

// ---------- thumbnails ----------
function thumbnail(img, side = 240) {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => {
      const scale = Math.min(1, side / Math.max(el.width, el.height));
      const c = document.createElement("canvas");
      c.width = Math.round(el.width * scale);
      c.height = Math.round(el.height * scale);
      c.getContext("2d").drawImage(el, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", 0.7));
    };
    el.onerror = reject;
    el.src = `data:${img.media_type};base64,${img.data}`;
  });
}

// ---------- tabs ----------
function showTab(tab) {
  // "compare" opens the last comparison, or the history list to pick products first.
  if (tab === "compare") {
    // Use the products checked in the history list, if any.
    if (selected.size >= 2 && [...selected].join() !== compareIds.join()) {
      compareIds = [...selected];
      $("#ai-result").innerHTML = "";
      $("#compare-error").hidden = true;
    }
    if (compareEntries().length < 2) tab = "history";
    else renderCompare();
  }
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  $("#history").hidden = tab !== "history";
  $("#compare").hidden = tab !== "compare";
  if (tab === "scan") {
    const hasResult = lastResult && $("#result").innerHTML;
    $("#result").hidden = !hasResult;
    $("#capture").hidden = Boolean(hasResult);
  } else {
    $("#capture").hidden = true;
    $("#result").hidden = true;
    $("#loading").hidden = true;
  }
  window.scrollTo({ top: 0 });
}
document.querySelectorAll(".tab").forEach((b) =>
  b.addEventListener("click", () => {
    // Tapping Scan while a result is shown starts a new scan.
    if (b.dataset.tab === "scan" && !$("#result").hidden) reset();
    showTab(b.dataset.tab);
  })
);

// ---------- history ----------
const selected = new Set();

function renderHistory() {
  const L = t();
  const list = loadHistory();
  for (const id of [...selected]) if (!list.some((e) => e.id === id)) selected.delete(id);
  $("#history-count").textContent = list.length ? String(list.length) : "";
  $("#history-empty").hidden = list.length > 0;
  $("#history-list").innerHTML = list
    .map((e) => {
      const r = e.result;
      const date = new Date(e.date).toLocaleDateString(lang, { month: "short", day: "numeric" });
      const ppd = pricePerDay(e);
      const sc = computeScore(r);
      const serious = (r.ingredients ?? []).filter((i) => ["caution", "warning", "danger"].includes(i.level)).length;
      const alerts = [
        [serious, L.alertIngredients, "alert-ing"],
        [r.allergens?.length ?? 0, L.allergens, "alert-allergy"],
        [r.interactions?.length ?? 0, L.alertInteractions, "alert-drug"],
      ].filter(([n]) => n > 0);
      const isSel = selected.has(e.id);
      return `<li class="h-card ${isSel ? "selected" : ""}">
        <button type="button" class="h-open" data-open="${esc(e.id)}">
          ${e.thumb ? `<img src="${e.thumb}" alt="">` : `<span class="h-noimg"></span>`}
          <span class="h-body">
            <span class="h-name">${esc(r.product?.name)}</span>
            <span class="h-sub">${esc(L.categories[r.product?.category] ?? "")} · ${esc(date)}${ppd ? ` · ¥${ppd}/${esc(L.perDay)}` : ""}</span>
            <span class="h-alerts">${
              alerts.length
                ? alerts.map(([n, label, cls]) => `<span class="alert-pill ${cls}">${esc(label)} ${n}</span>`).join("")
                : `<span class="alert-pill alert-none">${esc(L.noAlerts)}</span>`
            }</span>
          </span>
          <span class="h-scorebox grade-${sc.grade ?? "none"}">${sc.score ?? "—"}<small>${sc.grade ?? ""}</small></span>
        </button>
        <div class="h-actions">
          <label class="h-check"><input type="checkbox" data-id="${esc(e.id)}" ${isSel ? "checked" : ""}> ${esc(L.addCompare)}</label>
          <button type="button" class="h-img" data-image="${esc(e.id)}">${esc(L.viewImage)}</button>
          <button type="button" class="h-del" data-del="${esc(e.id)}">${esc(L.remove)}</button>
        </div>
      </li>`;
    })
    .join("");
  const n = selected.size;
  const btn = $("#compare-btn");
  btn.textContent = L.compareN.replace("{n}", n);
  btn.disabled = n < 2 || n > 4;
}

$("#history-list").addEventListener("change", (e) => {
  const id = e.target.dataset.id;
  if (!id) return;
  if (e.target.checked) {
    if (selected.size >= 4) { e.target.checked = false; return; }
    selected.add(id);
  } else selected.delete(id);
  renderHistory();
});

$("#history-list").addEventListener("click", (e) => {
  const open = e.target.closest("[data-open]")?.dataset.open;
  const del = e.target.closest("[data-del]")?.dataset.del;
  const image = e.target.closest("[data-image]");
  if (image) {
    const entry = loadHistory().find((x) => x.id === image.dataset.image);
    if (!entry) return;
    image.disabled = true;
    resultCard(entry.result, entry.thumb, t(), lang, entry.date)
      .then((canvas) => showImage({ canvas, name: entry.result.product?.name ?? "", fileName: imageFileName(t().appName, entry.result.product?.name, entry.date) }))
      .catch((err) => console.error(err))
      .finally(() => (image.disabled = false));
  } else if (del) {
    selected.delete(del);
    removeHistory(del);
  } else if (open) {
    const entry = loadHistory().find((x) => x.id === open);
    if (!entry) return;
    lastResult = entry.result;
    lastThumb = entry.thumb || "";
    lastDate = entry.date;
    renderResult(entry.result);
    showTab("scan");
  }
});

// ---------- compare ----------
let compareIds = [];

$("#compare-btn").addEventListener("click", () => {
  compareIds = [...selected];
  $("#ai-result").innerHTML = "";
  $("#compare-error").hidden = true;
  renderCompare();
  showTab("compare");
});
$("#back-history").addEventListener("click", () => showTab("history"));

function compareEntries() {
  const list = loadHistory();
  return compareIds.map((id) => list.find((e) => e.id === id)).filter(Boolean);
}

function renderCompare() {
  $("#compare-table").innerHTML = renderCompareTable(compareEntries(), t());
  $("#compare-share").innerHTML = shareBar(t().compareShareTitle);
  bindShare($("#compare-share .share-bar"), {
    text: () => compareText(compareEntries(), t(), pricePerDay),
    subject: () => t().mailSubjectCompare,
    image: () => compareCard(compareEntries(), t(), lang, pricePerDay),
    fileName: () => imageFileName(t().appName, t().compareTitle),
  });
}

$("#compare-table").addEventListener("input", (e) => {
  const id = e.target.dataset.id;
  if (!id) return;
  updateHistory(id, { price: e.target.value });
  const entry = loadHistory().find((x) => x.id === id);
  const ppd = entry && pricePerDay(entry);
  document.querySelector(`[data-ppd="${CSS.escape(id)}"]`).textContent = ppd ? `${t().perDay} ¥${ppd.toLocaleString()}` : "";
});

$("#ai-compare-btn").addEventListener("click", async () => {
  const entries = compareEntries();
  $("#compare-error").hidden = true;
  $("#ai-result").innerHTML = "";
  $("#ai-loading").hidden = false;
  $("#ai-compare-btn").disabled = true;
  try {
    const body = await api.compare(entries.map((e) => ({ result: e.result, price: Number(e.price) || 0 })), $("#goal").value, lang);
    $("#ai-result").innerHTML = renderAiCompare(body, t());
  } catch (err) {
    const el = $("#compare-error");
    el.textContent = t().errors[err.message] || t().errors.default;
    el.hidden = false;
  } finally {
    $("#ai-loading").hidden = true;
    $("#ai-compare-btn").disabled = false;
  }
});

// ---------- share ----------
// Web Share needs a secure context (localhost on the computer, not http://192.168.x.x on a phone).
const canNativeShare = typeof navigator.share === "function";

function shareBar(title) {
  const L = t();
  return `<section class="card share-bar">
    <h2>${esc(title)}</h2>
    <div class="share-grid">
      <button type="button" class="share-btn share-wide share-line" data-share="image">${esc(L.shareImage)}</button>
      <a class="share-btn share-wide" data-share="line" href="#" target="_blank" rel="noopener">${esc(L.shareLine)}</a>
      <a class="share-btn" data-share="mail" href="#">${esc(L.shareMail)}</a>
      <button type="button" class="share-btn" data-share="copy">${esc(L.shareCopy)}</button>
      ${canNativeShare ? `<button type="button" class="share-btn share-wide" data-share="native">${esc(L.shareMore)}</button>` : ""}
    </div>
    <p class="share-status small muted" role="status"></p>
  </section>`;
}

function bindShare(bar, src) {
  if (!bar) return;
  const status = $(".share-status", bar);
  // Links get their href at tap time so they always carry the current text and language.
  bar.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-share]");
    if (!btn) return;
    const kind = btn.dataset.share;
    status.textContent = "";
    if (kind === "line") btn.href = lineUrl(src.text());
    else if (kind === "mail") btn.href = mailUrl(src.subject(), src.text());
    else if (kind === "copy") {
      if (copyText(src.text())) status.textContent = t().copied;
      else openShareDialog({ text: src.text() });
    } else if (kind === "native") {
      try { await navigator.share({ title: src.subject(), text: src.text() }); } catch {}
    } else if (kind === "image") {
      btn.disabled = true;
      status.textContent = t().imageMaking;
      try {
        showImage({ canvas: await src.image(), name: src.subject(), fileName: src.fileName() });
        status.textContent = "";
      } catch (err) {
        console.error(err);
        status.textContent = t().errors.default;
      } finally {
        btn.disabled = false;
      }
    }
  });
}

const dialog = $("#share-dialog");
$("#share-close").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });

// In the claude.ai artifact a page cannot download directly; the viewer's `downloads`
// capability asks them to confirm the save. Locally a plain download link is enough.
const downloadsPromise = window.claude?.use ? window.claude.use("downloads") : Promise.resolve(null);

const isTouch = window.matchMedia?.("(pointer: coarse)").matches ?? false;

/** Saves the image and returns the message that tells the viewer where it went. */
async function saveImage(file, url, fileName, folder) {
  const L = t();
  const downloads = await downloadsPromise;
  if (downloads && file) {
    try {
      await downloads.save({ filename: fileName, data: file });
      return (isTouch ? L.savedTouch : L.savedFile).replace("{file}", fileName);
    } catch (e) {
      return e?.code === "declined" ? "" : L.saveFailed;
    }
  }
  if (folder) {
    try {
      return L.savedCloud.replace("{file}", (await api.saveImage(url, fileName)).file);
    } catch (e) {
      console.error(e);
      return L.saveFailed;
    }
  }
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  return L.savedFile.replace("{file}", fileName);
}

// Neither long-press nor the share menu reliably reaches Photos from inside claude.ai, but a
// screenshot always does: show the card full screen, one screen-sized page at a time.
const shotDialog = $("#shot-dialog");
let shotCanvas = null;
let shotPage = 0;

function renderShot() {
  if (!shotCanvas || !shotDialog.open) return;
  const L = t();
  const box = $("#shot-page");
  const width = Math.min(box.clientWidth, 520);
  const pageH = Math.max(400, (box.clientHeight / width) * shotCanvas.width);
  const pages = splitPages(shotCanvas.height, pageH, shotCanvas.breaks, shotCanvas.weakBreaks);
  shotPage = Math.min(shotPage, pages.length - 1);
  box.replaceChildren(pageCanvas(shotCanvas, pages[shotPage], pageH));
  $("#shot-count").textContent = `${shotPage + 1}/${pages.length}`;
  $("#shot-prev").textContent = L.shotPrev;
  $("#shot-next").textContent = L.shotNext;
  $("#shot-close").textContent = L.close;
  $("#shot-prev").disabled = shotPage === 0;
  $("#shot-next").disabled = shotPage === pages.length - 1;
}

let tipTimer = 0;
function openShots(canvas) {
  shotCanvas = canvas;
  shotPage = 0;
  shotDialog.showModal();
  renderShot();
  // A short tip that fades before the viewer takes the screenshot, so it is not in the picture.
  const tip = $("#shot-tip");
  tip.textContent = t().shotTip;
  tip.hidden = false;
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => (tip.hidden = true), 3500);
}

/** On a phone the image goes straight to the screenshot view: the fewest taps to Photos. */
function showImage(args) {
  openShareDialog(args);
}
$("#shot-prev").addEventListener("click", () => { shotPage--; renderShot(); });
$("#shot-next").addEventListener("click", () => { shotPage++; renderShot(); });
$("#shot-close").addEventListener("click", () => shotDialog.close());
$("#shot-tip").addEventListener("click", (e) => (e.currentTarget.hidden = true));
shotDialog.addEventListener("close", () => { shotCanvas = null; $("#shot-page").replaceChildren(); });
window.addEventListener("resize", renderShot);

async function openShareDialog({ text, canvas, name, fileName }) {
  const L = t();
  $("#share-close").textContent = L.close;
  const body = $("#share-body");
  if (canvas) {
    const url = canvas.toDataURL("image/png");
    const file = await canvasFile(canvas, fileName);
    const canShareFile = file && navigator.canShare?.({ files: [file] });
    // On the computer the local server can save into iCloud Drive, which the phone also sees.
    const folder = (await api.imageFolder?.()) ?? false;
    body.innerHTML = `
      ${isTouch ? `<p class="save-hint">${esc(L.sendHint)}</p>` : ""}
      <div class="share-grid">
        ${isTouch ? `<button type="button" class="share-btn share-wide share-main" id="share-send">${esc(L.sendImage)}</button>` : ""}
        ${!isTouch && canShareFile ? `<button type="button" class="share-btn" id="share-file">${esc(L.shareImageBtn)}</button>` : ""}
        <button type="button" class="share-btn ${!isTouch && canShareFile ? "" : "share-wide"}" id="share-save">${esc(folder ? L.saveCloud : isTouch ? L.saveAsFile : L.saveImage)}</button>
      </div>
      <p class="small" id="save-status" role="status" hidden></p>
      <img class="share-img" src="${url}" alt="${esc(name)}">
      <p class="small muted">${esc(L.imageAgain)}</p>`;
    const say = (msg) => { const el = $("#save-status"); el.textContent = msg; el.hidden = !msg; };
    const shareFile = () => navigator.share({ files: [file], title: name });
    // The share sheet lists LINE directly. Where the page may not open it (inside the app's
    // frame), fall back to the viewer's save prompt and say so, so the viewer can report it.
    $("#share-send")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      say("");
      try {
        if (!canShareFile) throw new Error("no-share");
        await shareFile();
      } catch (err) {
        if (err?.name !== "AbortError") say(L.sendFallback + " " + (await saveImage(file, url, fileName, false)));
      }
      btn.disabled = false;
    });
    $("#share-file")?.addEventListener("click", () =>
      shareFile().catch((e) => { if (e?.name !== "AbortError") say(L.saveFailed); }));
    $("#share-save").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      say(await saveImage(file, url, fileName, folder));
      btn.disabled = false;
    });
  } else {
    body.innerHTML = `<p class="small muted">${esc(L.copyManual)}</p><textarea class="share-text" readonly rows="12">${esc(text)}</textarea>`;
  }
  dialog.showModal();
  body.scrollTop = 0;
}

// ---------- init ----------
onHistoryChange(() => {
  renderHistory();
  // Keep the comparison table in sync when history changes elsewhere (another device), but
  // not while the viewer is typing a price into it.
  if (!$("#compare").hidden && !document.activeElement?.classList.contains("price")) renderCompare();
});
applyLang();
api.isDemo().then((demo) => ($("#demo-banner").hidden = !demo));
