/* app.js — hash-routed SPA. Renders screens into #view and wires up actions.
 * Routes:
 *   #/                 dashboard (estimates overview)
 *   #/invoices         invoices overview
 *   #/clients          client list
 *   #/client/:id       client edit (id "new" for create)
 *   #/new              create estimate -> redirects to #/doc/:id
 *   #/doc/:id          view/edit a document
 *   #/settings         business profile + backup
 */
(function () {
  "use strict";

  const view = document.getElementById("view");
  const $ = (sel, root = document) => root.querySelector(sel);

  /* ---------- helpers ---------- */
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = Store.money ? Store.money : (n) => "$" + Number(n).toFixed(2);

  const statusChip = (s) =>
    `<span class="chip chip-${esc(s)}">${esc(s)}</span>`;

  function addDays(iso, days) {
    const d = new Date(iso); d.setDate(d.getDate() + (Number(days) || 0));
    return d.toISOString().slice(0, 10);
  }

  /* ---------- screens ---------- */

  function dashboard(type) {
    const isInv = type === "invoice";
    const docs = Store.getDocuments(type);
    const open = docs.filter(d => isInv ? d.status !== "paid" : d.status === "draft" || d.status === "sent");
    const openTotal = open.reduce((s, d) => s + Store.totals(d).total, 0);

    const rows = docs.map(d => {
      const c = Store.getClient(d.clientId);
      const t = Store.totals(d);
      return `<a class="card row" href="#/doc/${d.id}">
        <div>
          <div class="row-title">${esc(c ? c.name : "No client")} <span class="muted">#${d.number}</span></div>
          <div class="muted sm">${esc(d.issueDate)} · ${d.items.length} item${d.items.length === 1 ? "" : "s"}</div>
        </div>
        <div class="row-right">
          <div class="amount">${money(t.total)}</div>
          ${statusChip(d.status)}
        </div>
      </a>`;
    }).join("") || `<div class="empty">No ${isInv ? "invoices" : "estimates"} yet.<br><a class="link" href="#/new${isInv ? "?type=invoice" : ""}">Create your first →</a></div>`;

    view.innerHTML = `
      <header class="screen-head">
        <h1>${isInv ? "Invoices" : "Estimates"}</h1>
        <a class="btn btn-primary" href="#/new${isInv ? "?type=invoice" : ""}">＋ New</a>
      </header>
      <div class="stat">
        <div class="stat-label">${isInv ? "Outstanding" : "Open value"}</div>
        <div class="stat-value">${money(openTotal)}</div>
        <div class="muted sm">${open.length} open · ${docs.length} total</div>
      </div>
      <div class="list">${rows}</div>`;
  }

  function clientsScreen() {
    const clients = Store.getClients();
    const rows = clients.map(c => `
      <a class="card row" href="#/client/${c.id}">
        <div>
          <div class="row-title">${esc(c.name)}</div>
          <div class="muted sm">${esc(c.email || c.phone || "—")}</div>
        </div>
        <span class="chev">›</span>
      </a>`).join("") || `<div class="empty">No clients yet.</div>`;

    view.innerHTML = `
      <header class="screen-head">
        <h1>Clients</h1>
        <a class="btn btn-primary" href="#/client/new">＋ Add</a>
      </header>
      <div class="list">${rows}</div>`;
  }

  function clientEdit(id) {
    const c = id === "new" ? { name: "", email: "", phone: "", address: "" } : Store.getClient(id);
    if (!c) return go("#/clients");
    view.innerHTML = `
      <header class="screen-head">
        <a class="back" href="#/clients">‹ Clients</a>
        <h1>${id === "new" ? "New client" : "Edit client"}</h1>
      </header>
      <form id="clientForm" class="card form">
        ${field("name", "Name", c.name, "text", true)}
        ${field("email", "Email", c.email, "email")}
        ${field("phone", "Phone", c.phone, "tel")}
        ${textarea("address", "Address", c.address)}
        <button class="btn btn-primary block" type="submit">Save client</button>
        ${id !== "new" ? `<button class="btn btn-danger block" type="button" id="delClient">Delete client</button>` : ""}
      </form>`;

    $("#clientForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const data = formData(e.target);
      if (id !== "new") data.id = id;
      Store.saveClient(data);
      go("#/clients");
    });
    const del = $("#delClient");
    if (del) del.addEventListener("click", () => {
      if (confirm("Delete this client?")) { Store.deleteClient(id); go("#/clients"); }
    });
  }

  function docScreen(id) {
    const doc = Store.getDocument(id);
    if (!doc) return go("#/");
    const isInv = doc.type === "invoice";
    const clients = Store.getClients();
    const t = Store.totals(doc);

    const itemRows = doc.items.map((it, i) => `
      <div class="item" data-i="${i}">
        <input class="it-desc" placeholder="Description" value="${esc(it.desc)}">
        <div class="item-nums">
          <input class="it-qty" inputmode="decimal" placeholder="Qty" value="${esc(it.qty)}">
          <input class="it-rate" inputmode="decimal" placeholder="Rate" value="${esc(it.rate)}">
          <span class="it-amt">${money((Number(it.qty) || 0) * (Number(it.rate) || 0))}</span>
          <button class="it-del" type="button" aria-label="Remove">✕</button>
        </div>
      </div>`).join("");

    const clientOpts = `<option value="">Select client…</option>` +
      clients.map(c => `<option value="${c.id}" ${c.id === doc.clientId ? "selected" : ""}>${esc(c.name)}</option>`).join("");

    const statuses = isInv ? ["draft", "sent", "paid"] : ["draft", "sent", "accepted", "declined"];

    view.innerHTML = `
      <header class="screen-head">
        <a class="back" href="#/${isInv ? "invoices" : ""}">‹ Back</a>
        <h1>${isInv ? "Invoice" : "Estimate"} #${doc.number}</h1>
      </header>

      <div class="card form">
        <label class="lbl">Client
          <div class="row-inline">
            <select id="clientSel">${clientOpts}</select>
            <a class="btn btn-ghost sm" href="#/client/new">＋</a>
          </div>
        </label>
        <div class="grid2">
          ${field("issueDate", "Date", doc.issueDate, "date")}
          ${field("validDays", isInv ? "Due (days)" : "Valid (days)", doc.validDays, "number")}
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h2>Line items</h2></div>
        <div id="items">${itemRows}</div>
        <button class="btn btn-ghost block" id="addItem" type="button">＋ Add line item</button>
      </div>

      <div class="card form">
        <div class="grid2">
          ${field("taxRate", "Tax %", doc.taxRate, "number")}
          ${field("discount", "Discount", doc.discount, "number")}
        </div>
        ${textarea("notes", "Notes", doc.notes)}
      </div>

      <div class="card totals">
        <div><span>Subtotal</span><span>${money(t.subtotal)}</span></div>
        ${t.discount ? `<div><span>Discount</span><span>-${money(t.discount)}</span></div>` : ""}
        ${doc.taxRate ? `<div><span>Tax (${esc(doc.taxRate)}%)</span><span>${money(t.tax)}</span></div>` : ""}
        <div class="grand"><span>${isInv ? "Amount due" : "Total"}</span><span>${money(t.total)}</span></div>
      </div>

      <div class="card">
        <div class="card-head"><h2>Photos</h2></div>
        <div id="photoGrid" class="photo-grid">${photoThumbs(doc.photos)}</div>
        <label class="btn btn-ghost block" style="text-align:center">＋ Add photo
          <input id="photoInput" type="file" accept="image/*" multiple hidden>
        </label>
      </div>

      <div class="card">
        <div class="card-head"><h2>Client signature</h2></div>
        <div id="sigArea">${sigAreaHTML(doc.signature)}</div>
      </div>

      <div class="card">
        <div class="card-head"><h2>Email to client to sign</h2></div>
        <div id="esignArea">${esignCardHTML(doc)}</div>
      </div>

      <div class="card form">
        <label class="lbl">Status
          <select id="statusSel">
            ${statuses.map(s => `<option value="${s}" ${s === doc.status ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </label>
      </div>

      <div class="actions-grid">
        <button class="btn btn-primary" id="pdfBtn">⬇︎ PDF</button>
        <button class="btn btn-primary" id="shareBtn">⇪ Share</button>
        <button class="btn btn-primary" id="emailBtn">✉︎ Email</button>
        ${!isInv ? `<button class="btn btn-accent" id="convertBtn">→ Invoice</button>` : ""}
        <button class="btn btn-danger" id="delDoc">Delete</button>
      </div>
      <div class="pad"></div>`;

    /* --- live editing: collect current form into the doc object --- */
    function collect() {
      doc.clientId = $("#clientSel").value || null;
      doc.issueDate = $("[name=issueDate]").value;
      doc.validDays = Number($("[name=validDays]").value) || 0;
      doc.taxRate = Number($("[name=taxRate]").value) || 0;
      doc.discount = Number($("[name=discount]").value) || 0;
      doc.notes = $("[name=notes]").value;
      doc.status = $("#statusSel").value;
      if (doc.type === "invoice" && doc.status === "paid" && !doc.paidAt) doc.paidAt = Date.now();
      doc.items = [...document.querySelectorAll("#items .item")].map(el => ({
        id: Store.uid(),
        desc: $(".it-desc", el).value,
        qty: $(".it-qty", el).value,
        rate: $(".it-rate", el).value
      }));
      Store.saveDocument(doc);
    }
    function recalcAndSave() {
      collect();
      // refresh amounts + totals in place without a full re-render
      document.querySelectorAll("#items .item").forEach(el => {
        const q = Number($(".it-qty", el).value) || 0, r = Number($(".it-rate", el).value) || 0;
        $(".it-amt", el).textContent = money(q * r);
      });
      const tt = Store.totals(doc);
      const tb = $(".totals");
      tb.innerHTML = `
        <div><span>Subtotal</span><span>${money(tt.subtotal)}</span></div>
        ${tt.discount ? `<div><span>Discount</span><span>-${money(tt.discount)}</span></div>` : ""}
        ${doc.taxRate ? `<div><span>Tax (${esc(doc.taxRate)}%)</span><span>${money(tt.tax)}</span></div>` : ""}
        <div class="grand"><span>${isInv ? "Amount due" : "Total"}</span><span>${money(tt.total)}</span></div>`;
    }

    // autosave on any input/change
    view.addEventListener("input", recalcAndSave);
    view.addEventListener("change", recalcAndSave);

    $("#addItem").addEventListener("click", () => {
      doc.items.push({ id: Store.uid(), desc: "", qty: 1, rate: 0 });
      Store.saveDocument(doc);
      docScreen(id); // re-render to add the row
    });
    document.querySelectorAll(".it-del").forEach(btn =>
      btn.addEventListener("click", (e) => {
        const i = Number(e.target.closest(".item").dataset.i);
        doc.items.splice(i, 1);
        Store.saveDocument(doc);
        docScreen(id);
      }));

    $("#pdfBtn").addEventListener("click", () => { collect(); PDF.download(doc); });
    $("#shareBtn").addEventListener("click", () => { collect(); shareDoc(doc); });
    $("#emailBtn").addEventListener("click", () => { collect(); emailDoc(doc); });
    $("#delDoc").addEventListener("click", () => {
      if (confirm("Delete this document?")) { Store.deleteDocument(id); go(isInv ? "#/invoices" : "#/"); }
    });
    const conv = $("#convertBtn");
    if (conv) conv.addEventListener("click", () => {
      collect();
      const inv = Store.convertToInvoice(id);
      if (inv) go("#/doc/" + inv.id);
    });

    // --- Photos ---
    $("#photoInput").addEventListener("change", async (e) => {
      const files = [...e.target.files];
      e.target.value = "";                       // allow re-picking the same file
      for (const f of files) {
        try {
          const img = await readImageScaled(f, 1200, 0.6);
          doc.photos.push({ id: Store.uid(), ...img });
          Store.saveDocument(doc);               // throws if storage is full
        } catch (err) {
          doc.photos.pop();
          alert(isQuota(err)
            ? "This device's storage is full — that photo is too large to save. Remove a photo or export a backup first."
            : "Sorry, that photo couldn't be added.");
          break;
        }
      }
      docScreen(id);
    });
    document.querySelectorAll(".thumb-del").forEach(btn =>
      btn.addEventListener("click", (e) => {
        doc.photos.splice(Number(e.currentTarget.dataset.i), 1);
        Store.saveDocument(doc);
        docScreen(id);
      }));

    // --- Signature ---
    const addSig = $("#addSig");
    if (addSig) addSig.addEventListener("click", () => openSignaturePad(doc, () => docScreen(id)));
    const clearSig = $("#clearSig");
    if (clearSig) clearSig.addEventListener("click", () => {
      doc.signature = null;
      Store.saveDocument(doc);
      docScreen(id);
    });

    // --- Remote signing (BoldSign via the signing-service Worker) ---
    const sendSign = $("#sendSign");
    if (sendSign) sendSign.addEventListener("click", () => { collect(); sendForSignature(doc, id); });
    const resendSign = $("#resendSign");
    if (resendSign) resendSign.addEventListener("click", () => { doc.esign = null; collect(); sendForSignature(doc, id); });
    const refreshSign = $("#refreshSign");
    if (refreshSign) refreshSign.addEventListener("click", () => refreshSigning(doc, id));
    const dlSigned = $("#dlSigned");
    if (dlSigned) dlSigned.addEventListener("click", () => {
      const base = signingBase();
      if (!base) return;
      const tok = encodeURIComponent(Store.getBusiness().signingToken || "");
      // new tab can't set an auth header, so the token rides as a query param here
      window.open(`${base}/download?documentId=${encodeURIComponent(doc.esign.documentId)}&token=${tok}`, "_blank");
    });
  }

  /* ---------- remote-signing helpers ---------- */
  function signingBase() {
    return (Store.getBusiness().signingUrl || "").replace(/\/+$/, "");
  }
  function signingAuthHeaders(extra) {
    const t = Store.getBusiness().signingToken || "";
    return Object.assign({}, extra, t ? { "Authorization": "Bearer " + t } : {});
  }

  function esignCardHTML(doc) {
    if (!signingBase()) {
      return `<p class="muted sm">Set up email signing in <a href="#/settings">Settings</a> to send this to your client to sign on their own phone.</p>`;
    }
    const e = doc.esign;
    if (!e) {
      return `<p class="muted sm">Email this ${doc.type} to the client to review and sign on their phone — no app or account needed on their end.</p>
        <button class="btn btn-accent block" id="sendSign" type="button">✉︎ Send for signature</button>`;
    }
    if (e.status === "completed") {
      return `<p class="muted sm">✅ Signed remotely by <strong>${esc(e.signerEmail)}</strong>${e.signedAt ? " · " + esc(new Date(e.signedAt).toLocaleString()) : ""}</p>
        <button class="btn btn-primary block" id="dlSigned" type="button">⬇︎ Download signed PDF</button>`;
    }
    const label = e.status === "declined" ? "Declined by client"
      : e.status === "expired" ? "Request expired" : "Awaiting signature";
    return `<p class="muted sm">Sent to <strong>${esc(e.signerEmail)}</strong> · ${esc(label)}<br>
        <span class="sm">${esc(new Date(e.sentAt).toLocaleString())}</span></p>
      <div class="grid2">
        <button class="btn btn-ghost" id="refreshSign" type="button">↻ Refresh</button>
        <button class="btn btn-ghost" id="resendSign" type="button">Resend</button>
      </div>`;
  }

  async function sendForSignature(doc, id) {
    const base = signingBase();
    const client = Store.getClient(doc.clientId);
    if (!base) return alert("Add your signing service URL in Settings first.");
    if (!client || !client.email) return alert("This document needs a client with an email address first.");
    const btn = $("#sendSign") || $("#resendSign");
    if (btn) { btn.disabled = true; btn.textContent = "Sending…"; }
    try {
      const res = await fetch(`${base}/send`, {
        method: "POST",
        headers: signingAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          title: `${doc.type === "invoice" ? "Invoice" : "Estimate"} #${doc.number}`,
          signerName: client.name,
          signerEmail: client.email,
          pdfBase64: PDF.base64(doc)
        })
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      if (!data.documentId) throw new Error("No document id returned");
      doc.esign = { documentId: data.documentId, status: "sent", signerEmail: client.email, sentAt: Date.now(), signedAt: null };
      Store.saveDocument(doc);
      toast("Sent to " + client.email);
    } catch (err) {
      alert("Could not send for signature: " + err.message);
    }
    docScreen(id);
  }

  async function refreshSigning(doc, id) {
    const base = signingBase();
    if (!base || !doc.esign) return;
    const btn = $("#refreshSign");
    if (btn) { btn.disabled = true; btn.textContent = "Checking…"; }
    try {
      const res = await fetch(`${base}/status?documentId=${encodeURIComponent(doc.esign.documentId)}`,
        { headers: signingAuthHeaders() });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      doc.esign.status = data.status || doc.esign.status;
      if (doc.esign.status === "completed") {
        doc.esign.signedAt = doc.esign.signedAt || Date.now();
        if (doc.type === "estimate") doc.status = "accepted";
      }
      Store.saveDocument(doc);
    } catch (err) {
      alert("Could not refresh status: " + err.message);
    }
    docScreen(id);
  }

  /* ---------- photos + signature helpers ---------- */
  function photoThumbs(photos) {
    if (!photos || !photos.length) return `<p class="muted sm">No photos added.</p>`;
    return photos.map((p, i) => `
      <div class="thumb">
        <img src="${p.dataUrl}" alt="">
        <button class="thumb-del" data-i="${i}" type="button" aria-label="Remove photo">✕</button>
      </div>`).join("");
  }

  function sigAreaHTML(sig) {
    if (sig && sig.dataUrl) {
      return `<div class="sig-saved">
          <img src="${sig.dataUrl}" alt="signature">
          <p class="muted sm">Accepted by <strong>${esc(sig.name || "")}</strong><br>
            ${esc(new Date(sig.signedAt).toLocaleString())}</p>
          <button class="btn btn-danger block" id="clearSig" type="button">Clear signature</button>
        </div>`;
    }
    return `<p class="muted sm">Not signed yet. Hand the device to your client to sign.</p>
      <button class="btn btn-accent block" id="addSig" type="button">✍︎ Add signature</button>`;
  }

  // Downscale an uploaded image to a max dimension and re-encode as JPEG so it
  // fits in localStorage. Returns { dataUrl, w, h }.
  function readImageScaled(file, maxDim, quality) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onerror = () => reject(fr.error);
      fr.onload = () => {
        const img = new Image();
        img.onload = () => {
          let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          const scale = Math.min(1, maxDim / Math.max(w, h));
          w = Math.max(1, Math.round(w * scale));
          h = Math.max(1, Math.round(h * scale));
          const cv = document.createElement("canvas");
          cv.width = w; cv.height = h;
          cv.getContext("2d").drawImage(img, 0, 0, w, h);
          resolve({ dataUrl: cv.toDataURL("image/jpeg", quality), w, h });
        };
        img.onerror = () => reject(new Error("Unreadable image"));
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  function isQuota(e) {
    return !!e && (e.name === "QuotaExceededError" || e.code === 22 || e.code === 1014);
  }

  // Modal signature pad: draw with finger/mouse, capture name, save to the doc.
  function openSignaturePad(doc, onDone) {
    const overlay = document.createElement("div");
    overlay.className = "modal";
    overlay.innerHTML = `
      <div class="modal-card">
        <h2>Sign here</h2>
        <p class="muted sm">Sign in the box, then enter your name.</p>
        <canvas id="sigCanvas" class="sig-pad"></canvas>
        <input id="sigName" type="text" placeholder="Full name" autocomplete="name">
        <div class="modal-actions">
          <button class="btn btn-ghost" id="sigClear" type="button">Clear</button>
          <button class="btn btn-ghost" id="sigCancel" type="button">Cancel</button>
          <button class="btn btn-primary" id="sigSave" type="button">Save</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const canvas = overlay.querySelector("#sigCanvas");
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.scale(dpr, dpr);
    ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#0f172a";

    let drawing = false, dirty = false, last = null;
    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      const p = e.touches ? e.touches[0] : e;
      return { x: p.clientX - r.left, y: p.clientY - r.top };
    };
    const start = (e) => { e.preventDefault(); drawing = true; last = pos(e); };
    const move = (e) => {
      if (!drawing) return;
      e.preventDefault();
      const p = pos(e);
      ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      last = p; dirty = true;
    };
    const end = () => { drawing = false; };
    canvas.addEventListener("pointerdown", start);
    canvas.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    canvas.addEventListener("touchstart", start, { passive: false });
    canvas.addEventListener("touchmove", move, { passive: false });
    canvas.addEventListener("touchend", end);

    const close = () => { window.removeEventListener("pointerup", end); overlay.remove(); };
    overlay.querySelector("#sigClear").onclick = () => { ctx.clearRect(0, 0, canvas.width, canvas.height); dirty = false; };
    overlay.querySelector("#sigCancel").onclick = close;
    overlay.querySelector("#sigSave").onclick = () => {
      const name = overlay.querySelector("#sigName").value.trim();
      if (!dirty) return alert("Please sign in the box first.");
      if (!name) return alert("Please enter the signer's name.");
      doc.signature = { dataUrl: canvas.toDataURL("image/png"), w: canvas.width, h: canvas.height, name, signedAt: Date.now() };
      if (doc.type === "estimate") doc.status = "accepted"; // signing accepts the estimate
      try { Store.saveDocument(doc); }
      catch (e) { doc.signature = null; return alert(isQuota(e) ? "Storage is full — couldn't save the signature." : "Couldn't save the signature."); }
      close();
      onDone();
    };
  }

  function settingsScreen() {
    const b = Store.getBusiness();
    const curOpts = Object.keys(Store.CURRENCIES)
      .map(k => `<option value="${k}" ${k === b.currency ? "selected" : ""}>${k} (${Store.CURRENCIES[k]})</option>`).join("");
    view.innerHTML = `
      <header class="screen-head"><h1>Settings</h1></header>
      <form id="bizForm" class="card form">
        <h2>Your business</h2>
        ${field("name", "Business name", b.name, "text")}
        ${field("email", "Email", b.email, "email")}
        ${field("phone", "Phone", b.phone, "tel")}
        ${textarea("address", "Address", b.address)}
        <div class="grid2">
          ${field("taxRate", "Default tax %", b.taxRate, "number")}
          <label class="lbl">Currency<select name="currency">${curOpts}</select></label>
        </div>
        ${textarea("notes", "Default notes", b.notes)}
        <h2 style="margin-top:6px">Email signing (optional)</h2>
        <p class="muted sm">From the deploy runbook: paste your signing backend's URL and access token. Both stay only in this browser. Leave blank to use in-person signing only.</p>
        ${field("signingUrl", "Signing service URL", b.signingUrl, "text")}
        ${field("signingToken", "Signing access token", b.signingToken, "text")}
        <button class="btn btn-primary block" type="submit">Save</button>
      </form>
      <div class="card form">
        <h2>Backup</h2>
        <p class="muted sm">Your data lives only on this device. Export to back up or move to another device.</p>
        <button class="btn btn-ghost block" id="exportBtn" type="button">Export data (.json)</button>
        <label class="btn btn-ghost block" style="text-align:center">Import data
          <input id="importFile" type="file" accept="application/json" hidden>
        </label>
      </div>
      <p class="muted sm center">EstiMate · works offline · installs to your home screen</p>
      <div class="pad"></div>`;

    $("#bizForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const d = formData(e.target);
      d.taxRate = Number(d.taxRate) || 0;
      Store.saveBusiness(d);
      toast("Saved");
    });
    $("#exportBtn").addEventListener("click", () => {
      const blob = new Blob([Store.exportJSON()], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "estimate-backup.json";
      a.click();
    });
    $("#importFile").addEventListener("change", (e) => {
      const file = e.target.files[0]; if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try { Store.importJSON(reader.result); toast("Imported"); router(); }
        catch { alert("That file could not be imported."); }
      };
      reader.readAsText(file);
    });
  }

  /* ---------- send actions ---------- */

  async function shareDoc(doc) {
    const file = PDF.file(doc);
    const client = Store.getClient(doc.clientId);
    const title = `${doc.type === "invoice" ? "Invoice" : "Estimate"} #${doc.number}`;
    const text = `Hi ${client ? client.name : ""}, here is ${title.toLowerCase()} for ${Store.money(Store.totals(doc).total)}.`;
    // Prefer sharing the actual PDF file (iOS share sheet -> Messages, Mail, WhatsApp…)
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title, text }); return; }
      catch (e) { if (e.name === "AbortError") return; }
    }
    // Fallback: download the PDF + open the share sheet with text only
    PDF.download(doc);
    if (navigator.share) { try { await navigator.share({ title, text }); } catch (_) {} }
    else toast("PDF downloaded");
  }

  function emailDoc(doc) {
    const client = Store.getClient(doc.clientId);
    const biz = Store.getBusiness();
    const title = `${doc.type === "invoice" ? "Invoice" : "Estimate"} #${doc.number}`;
    const total = Store.money(Store.totals(doc).total);
    const subject = `${title} from ${biz.name || "us"}`;
    const body =
      `Hi ${client ? client.name : ""},\n\n` +
      `Please find ${title.toLowerCase()} attached, total ${total}.\n` +
      (doc.notes ? `\n${doc.notes}\n` : "") +
      `\nThanks,\n${biz.name || ""}`;
    // The PDF can't be auto-attached via mailto, so download it first for the user to attach.
    PDF.download(doc);
    const to = client && client.email ? encodeURIComponent(client.email) : "";
    location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    toast("PDF downloaded — attach it to the email");
  }

  /* ---------- form field helpers ---------- */
  function field(name, label, val, type = "text", req = false) {
    // number inputs default to step="1", which rejects decimals (e.g. 8.5% tax)
    // and silently blocks form submission via constraint validation.
    const extra = type === "number" ? 'step="any" inputmode="decimal"' : "";
    return `<label class="lbl">${esc(label)}
      <input name="${name}" type="${type}" value="${esc(val)}" ${req ? "required" : ""} ${extra}>
    </label>`;
  }
  function textarea(name, label, val) {
    return `<label class="lbl">${esc(label)}
      <textarea name="${name}" rows="2">${esc(val)}</textarea>
    </label>`;
  }
  function formData(form) {
    const o = {};
    new FormData(form).forEach((v, k) => o[k] = v);
    return o;
  }

  /* ---------- toast ---------- */
  let toastTimer;
  function toast(msg) {
    let el = $("#toast");
    if (!el) { el = document.createElement("div"); el.id = "toast"; document.body.appendChild(el); }
    el.textContent = msg; el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 1800);
  }

  /* ---------- router ---------- */
  function go(hash) { location.hash = hash; }

  function router() {
    const raw = location.hash.replace(/^#/, "") || "/";
    const [path, query] = raw.split("?");
    const parts = path.split("/").filter(Boolean); // ["doc","abc"]
    const params = new URLSearchParams(query || "");

    setActiveTab(path);

    if (parts.length === 0) return dashboard("estimate");
    switch (parts[0]) {
      case "invoices": return dashboard("invoice");
      case "clients": return clientsScreen();
      case "client": return clientEdit(parts[1]);
      case "settings": return settingsScreen();
      case "new": {
        const type = params.get("type") === "invoice" ? "invoice" : "estimate";
        const doc = Store.createDocument(type);
        doc.items.push({ id: Store.uid(), desc: "", qty: 1, rate: 0 });
        Store.saveDocument(doc);
        return go("#/doc/" + doc.id);
      }
      case "doc": return docScreen(parts[1]);
      default: return dashboard("estimate");
    }
  }

  function setActiveTab(path) {
    const map = { "/": "dashboard", "/invoices": "invoices", "/clients": "clients",
                  "/settings": "settings", "/new": "new" };
    let key = map[path];
    if (!key) {
      if (path.startsWith("/invoices")) key = "invoices";
      else if (path.startsWith("/client")) key = "clients";
      else if (path.startsWith("/doc")) key = "dashboard";
    }
    document.querySelectorAll("#tabbar a").forEach(a =>
      a.classList.toggle("active", a.dataset.tab === key));
  }

  window.addEventListener("hashchange", router);
  window.addEventListener("DOMContentLoaded", router);
  if (document.readyState !== "loading") router();

  // register service worker for offline use
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
