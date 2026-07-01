/* EstiMate signing backend — Cloudflare Worker.
 *
 * A small, self-owned remote e-signing service for the EstiMate app. It stores
 * a document, emails the client a one-tap signing link, hosts nothing itself
 * (the signing PAGE is static and lives with the app), captures defensible
 * audit metadata (server-side IP + timestamp + consent + SHA-256 of the final
 * PDF), and emails the signed copy to both parties.
 *
 * Bindings (see wrangler.toml):
 *   DB    — D1 database (schema.sql)
 *   PDFS  — R2 bucket for original + signed PDFs
 * Vars / secrets:
 *   APP_TOKEN     — shared secret the contractor app sends as `Authorization: Bearer`
 *   RESEND_KEY    — Resend API key (email)
 *   SENDER_EMAIL  — verified "from" address, e.g. "EstiMate <sign@yourdomain.com>"
 *   SIGN_PAGE_URL — public URL of the static signing page, e.g.
 *                   https://you.github.io/.../estimate-app/sign.html
 *   ALLOW_ORIGIN  — the app's origin for CORS, e.g. https://you.github.io
 */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === "OPTIONS") return cors(env, new Response(null, { status: 204 }));

    try {
      if (request.method === "POST" && pathname === "/send")   return cors(env, await handleSend(request, env));
      if (request.method === "GET"  && pathname === "/request")return cors(env, await handleRequestInfo(url, env));
      if (request.method === "GET"  && pathname === "/pdf")    return cors(env, await handlePdf(url, env));
      if (request.method === "POST" && pathname === "/sign")   return cors(env, await handleSign(request, url, env));
      if (request.method === "GET"  && pathname === "/status") return cors(env, await handleStatus(request, url, env));
      if (request.method === "GET"  && pathname === "/download")return cors(env, await handleDownload(request, url, env));
      return cors(env, json({ error: "Not found" }, 404));
    } catch (err) {
      return cors(env, json({ error: String(err && err.message || err) }, 500));
    }
  }
};

/* ---------- contractor → backend (authenticated) ---------- */

async function handleSend(request, env) {
  requireAuth(request, env);
  const apiOrigin = new URL(request.url).origin;
  const body = await request.json();
  const { title, signerName, signerEmail, pdfBase64, senderEmail } = body || {};
  if (!signerEmail || !pdfBase64) return json({ error: "signerEmail and pdfBase64 are required" }, 400);

  const token = crypto.randomUUID();
  const now = Date.now();
  await env.PDFS.put(`original/${token}.pdf`, b64ToBytes(stripDataUri(pdfBase64)),
    { httpMetadata: { contentType: "application/pdf" } });

  const audit = { sent_at: now, viewed_at: null, signed_at: null, signer_ip: null, user_agent: null, consent: false, pdf_sha256: null };
  await env.DB.prepare(
    `INSERT INTO requests (token, title, signer_name, signer_email, sender_email, status, audit, created_at)
     VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`
  ).bind(token, title || "Document", signerName || "", signerEmail, senderEmail || "", JSON.stringify(audit), now).run();

  const link = `${env.SIGN_PAGE_URL}?t=${token}&api=${encodeURIComponent(apiOrigin)}`;
  await sendEmail(env, {
    to: signerEmail,
    subject: `Please review and sign: ${title || "your estimate"}`,
    html: `<p>Hi ${escapeHtml(signerName || "")},</p>
      <p>${escapeHtml(senderEmail || "Your contractor")} has sent you <strong>${escapeHtml(title || "an estimate")}</strong> to review and sign.</p>
      <p><a href="${link}" style="display:inline-block;padding:12px 18px;background:#0b3d91;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold">Review &amp; sign</a></p>
      <p>Or paste this link into your browser:<br>${link}</p>
      <p style="color:#64748b;font-size:12px">You are signing electronically under the U.S. ESIGN Act / UETA.</p>`
  });

  return json({ documentId: token });
}

async function handleStatus(request, url, env) {
  requireAuth(request, env);
  const row = await getRow(env, url.searchParams.get("documentId"));
  if (!row) return json({ error: "Not found" }, 404);
  return json({ status: row.status, audit: JSON.parse(row.audit || "{}") });
}

async function handleDownload(request, url, env) {
  // new-tab download can't set headers, so accept the app token as a query param too
  const tok = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") || url.searchParams.get("token");
  if (tok !== env.APP_TOKEN) return json({ error: "Unauthorized" }, 401);
  const row = await getRow(env, url.searchParams.get("documentId"));
  if (!row || row.status !== "completed") return json({ error: "Not available" }, 404);
  const obj = await env.PDFS.get(`signed/${row.token}.pdf`);
  if (!obj) return json({ error: "Missing file" }, 404);
  return new Response(obj.body, {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="signed-${row.token}.pdf"` }
  });
}

/* ---------- client signing page (public, scoped by per-document token) ---------- */

async function handleRequestInfo(url, env) {
  const row = await getRow(env, url.searchParams.get("t"));
  if (!row) return json({ error: "Not found" }, 404);
  // record first view
  const audit = JSON.parse(row.audit || "{}");
  if (!audit.viewed_at) {
    audit.viewed_at = Date.now();
    await env.DB.prepare(`UPDATE requests SET audit=? WHERE token=?`).bind(JSON.stringify(audit), row.token).run();
  }
  return json({ title: row.title, signerName: row.signer_name, status: row.status });
}

async function handlePdf(url, env) {
  const row = await getRow(env, url.searchParams.get("t"));
  if (!row) return json({ error: "Not found" }, 404);
  const which = row.status === "completed" ? `signed/${row.token}.pdf` : `original/${row.token}.pdf`;
  const obj = await env.PDFS.get(which);
  if (!obj) return json({ error: "Missing file" }, 404);
  return new Response(obj.body, { headers: { "Content-Type": "application/pdf" } });
}

async function handleSign(request, url, env) {
  const token = url.searchParams.get("t");
  const row = await getRow(env, token);
  if (!row) return json({ error: "Not found" }, 404);
  if (row.status === "completed") return json({ error: "Already signed" }, 409);

  const body = await request.json();
  const { signedPdfBase64, consent } = body || {};
  if (!signedPdfBase64) return json({ error: "signedPdfBase64 required" }, 400);
  if (consent !== true)  return json({ error: "Consent is required to sign electronically" }, 400);

  const bytes = b64ToBytes(stripDataUri(signedPdfBase64));
  await env.PDFS.put(`signed/${token}.pdf`, bytes, { httpMetadata: { contentType: "application/pdf" } });

  // Server-side audit facts the client cannot spoof.
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const ua = request.headers.get("User-Agent") || "";
  const sha = await sha256Hex(bytes);
  const audit = JSON.parse(row.audit || "{}");
  audit.signed_at = Date.now();
  audit.signer_ip = ip;
  audit.user_agent = ua;
  audit.consent = true;
  audit.pdf_sha256 = sha;

  await env.DB.prepare(`UPDATE requests SET status='completed', audit=? WHERE token=?`)
    .bind(JSON.stringify(audit), token).run();

  // Email the signed copy + audit summary to BOTH parties (independent records).
  const signedAtStr = new Date(audit.signed_at).toUTCString();
  const summary = `<p style="color:#64748b;font-size:12px">
      Signed ${signedAtStr}<br>IP ${escapeHtml(ip)}<br>SHA-256 ${sha}</p>`;
  const attachment = { filename: `signed-${row.title || token}.pdf`, content: bytesToB64(bytes) };
  const recipients = [row.signer_email, row.sender_email].filter(Boolean);
  for (const to of recipients) {
    await sendEmail(env, {
      to,
      subject: `Signed: ${row.title || "document"}`,
      html: `<p>The document <strong>${escapeHtml(row.title || "")}</strong> has been signed electronically.</p>${summary}`,
      attachments: [attachment]
    });
  }

  return json({ ok: true });
}

/* ---------- helpers ---------- */

function requireAuth(request, env) {
  const tok = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!tok || tok !== env.APP_TOKEN) throw new Response("Unauthorized", { status: 401 });
}

async function getRow(env, token) {
  if (!token) return null;
  return env.DB.prepare(`SELECT * FROM requests WHERE token=?`).bind(token).first();
}

async function sendEmail(env, { to, subject, html, attachments }) {
  const payload = { from: env.SENDER_EMAIL, to: [to], subject, html };
  if (attachments) payload.attachments = attachments;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": `Bearer ${env.RESEND_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!res.ok) console.error("Resend failed", res.status, await res.text());
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
}
function cors(env, res) {
  const h = new Headers(res.headers);
  h.set("Access-Control-Allow-Origin", env.ALLOW_ORIGIN || "*");
  h.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  h.set("Access-Control-Allow-Headers", "Content-Type,Authorization");
  return new Response(res.body, { status: res.status, headers: h });
}

function stripDataUri(s) { const i = s.indexOf("base64,"); return i >= 0 ? s.slice(i + 7) : s; }
function b64ToBytes(b64) {
  const bin = atob(b64); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64(bytes) {
  let bin = ""; const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(bin);
}
async function sha256Hex(bytes) {
  const buf = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
