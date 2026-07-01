/* sign.js — the client's signing page. Static; everything is scoped by the
 * per-document token (`t`) and the backend origin (`api`) carried in the URL.
 * Flow: fetch request info → show the PDF for review → consent + draw signature
 * → compose the signed PDF (pdf-lib appends a certificate page) → POST /sign.
 */
(function () {
  "use strict";
  const view = document.getElementById("view");
  const params = new URLSearchParams(location.search);
  const token = params.get("t");
  const api = (params.get("api") || "").replace(/\/+$/, "");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  if (!token || !api) { return msg("This signing link is invalid or incomplete."); }

  init();

  async function init() {
    try {
      const res = await fetch(`${api}/request?t=${encodeURIComponent(token)}`);
      if (!res.ok) throw new Error("not found");
      const info = await res.json();
      if (info.status === "completed") return msg("✅ This document has already been signed. Thank you!");
      render(info);
    } catch (e) {
      msg("Sorry, we couldn't load this document. The link may have expired.");
    }
  }

  function render(info) {
    view.innerHTML = `
      <header class="screen-head"><h1>Review &amp; sign</h1></header>
      <div class="card">
        <div class="row-title">${esc(info.title || "Document")}</div>
        <p class="muted sm">Prepared for ${esc(info.signerName || "you")}. Please review the document below, then sign.</p>
        <object class="doc-frame" data="${api}/pdf?t=${encodeURIComponent(token)}" type="application/pdf">
          <p class="muted sm">Can't preview here — <a href="${api}/pdf?t=${encodeURIComponent(token)}" target="_blank">open the document</a>.</p>
        </object>
      </div>

      <div class="card">
        <div class="card-head"><h2>Your signature</h2></div>
        <canvas id="pad" class="sign-pad"></canvas>
        <div class="grid2" style="margin-top:8px">
          <button class="btn btn-ghost" id="clear" type="button">Clear</button>
          <span></span>
        </div>
        <label class="lbl" style="margin-top:10px">Full name
          <input id="name" type="text" value="${esc(info.signerName || "")}" autocomplete="name">
        </label>
        <label class="consent">
          <input type="checkbox" id="consent">
          <span class="muted sm">I agree to sign this document electronically and that my electronic
          signature is legally binding under the U.S. ESIGN Act and UETA.</span>
        </label>
        <button class="btn btn-primary block" id="submit" type="button">Agree &amp; sign</button>
      </div>
      <p class="muted sm center">Secured signing · your signature, IP, and a timestamp are recorded for both parties.</p>`;

    setupPad();
    document.getElementById("submit").addEventListener("click", submit);
  }

  /* signature pad */
  let pad, ctx, drawing = false, dirty = false, last = null;
  function setupPad() {
    pad = document.getElementById("pad");
    ctx = pad.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const r = pad.getBoundingClientRect();
    pad.width = Math.round(r.width * dpr); pad.height = Math.round(r.height * dpr);
    ctx.scale(dpr, dpr);
    ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#0f172a";
    const pos = (e) => { const b = pad.getBoundingClientRect(); const p = e.touches ? e.touches[0] : e;
      return { x: p.clientX - b.left, y: p.clientY - b.top }; };
    const start = (e) => { e.preventDefault(); drawing = true; last = pos(e); };
    const move = (e) => { if (!drawing) return; e.preventDefault(); const p = pos(e);
      ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p; dirty = true; };
    const end = () => { drawing = false; };
    pad.addEventListener("pointerdown", start);
    pad.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    pad.addEventListener("touchstart", start, { passive: false });
    pad.addEventListener("touchmove", move, { passive: false });
    pad.addEventListener("touchend", end);
    document.getElementById("clear").addEventListener("click", () => { ctx.clearRect(0, 0, pad.width, pad.height); dirty = false; });
  }

  async function submit() {
    const name = document.getElementById("name").value.trim();
    const consent = document.getElementById("consent").checked;
    if (!dirty) return alert("Please sign in the box.");
    if (!name) return alert("Please enter your full name.");
    if (!consent) return alert("Please check the consent box to sign electronically.");
    const btn = document.getElementById("submit");
    btn.disabled = true; btn.textContent = "Signing…";
    try {
      const sigPng = pad.toDataURL("image/png");
      const signedB64 = await composeSignedPdf(name, sigPng);
      const res = await fetch(`${api}/sign?t=${encodeURIComponent(token)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signedPdfBase64: signedB64, consent: true })
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      msg(`<div class="big-check">✅</div><h2>Signed — thank you!</h2>
        <p class="muted">A signed copy has been emailed to you and to the sender.</p>`);
    } catch (e) {
      btn.disabled = false; btn.textContent = "Agree & sign";
      alert("Sorry, signing failed: " + e.message);
    }
  }

  // Load the original PDF and append an "Electronic Signature Certificate" page.
  async function composeSignedPdf(name, sigDataUrl) {
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const srcBytes = await (await fetch(`${api}/pdf?t=${encodeURIComponent(token)}`)).arrayBuffer();
    const pdf = await PDFDocument.load(srcBytes);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const png = await pdf.embedPng(sigDataUrl);

    const page = pdf.addPage([612, 792]);
    const ink = rgb(0.06, 0.09, 0.16), mut = rgb(0.39, 0.45, 0.51), brand = rgb(0.04, 0.24, 0.57);
    page.drawRectangle({ x: 0, y: 784, width: 612, height: 8, color: brand });
    page.drawText("ELECTRONIC SIGNATURE CERTIFICATE", { x: 48, y: 740, size: 16, font: bold, color: ink });

    // signature image on a line
    const scale = Math.min(220 / png.width, 70 / png.height);
    const w = png.width * scale, h = png.height * scale;
    page.drawImage(png, { x: 48, y: 650, width: w, height: h });
    page.drawLine({ start: { x: 48, y: 648 }, end: { x: 288, y: 648 }, thickness: 0.5, color: ink });
    page.drawText(name, { x: 48, y: 632, size: 11, font, color: ink });

    const when = new Date().toUTCString();
    const lines = [
      `Signer: ${name}`,
      `Signed (UTC): ${when}`,
      `Consent: Agreed to sign electronically (ESIGN / UETA)`,
      `Document ID: ${token}`
    ];
    lines.forEach((t, i) => page.drawText(t, { x: 48, y: 590 - i * 18, size: 10, font, color: mut }));
    page.drawText("IP address and a tamper-evident hash of this signed file are recorded by the sender.",
      { x: 48, y: 500, size: 9, font, color: mut });

    const out = await pdf.save();
    return bytesToB64(out);
  }

  function bytesToB64(bytes) {
    let bin = ""; const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(bin);
  }

  function msg(html) { view.innerHTML = `<div class="card center-msg">${html}</div>`; }
})();
