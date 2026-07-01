# EstiMate signing backend — deploy runbook

This is a small **Cloudflare Worker** that powers "email the client a link to sign."
You run it on your own Cloudflare account (free tier, doesn't sleep) plus
[Resend](https://resend.com) for email (free tier: 3,000 emails/month). Total
cost: **$0** at a contractor's volume.

What it does: stores the estimate PDF, emails the client a one-tap signing link,
captures a defensible audit trail (server-side **IP + timestamp + consent +
SHA-256 hash** of the signed file), appends an **electronic-signature
certificate page**, and emails the signed copy to **both** you and the client.

> Heads-up on legal weight: this is a self-built signer. It is valid under ESIGN/UETA
> and hardened (consent, IP, timestamp, hash, certificate, copies to both parties),
> but it is **not** a certified provider's tamper-proof seal. For routine estimates
> this is reasonable; for high-stakes disputes a paid provider is stronger.

---

## What you need (one time)
- A free **Cloudflare** account.
- A free **Resend** account **and a domain you can add DNS records to** (required so
  signing emails don't land in spam — you can't send from a plain Gmail address).
- Node.js installed locally (for the `wrangler` CLI).

## Step 1 — Get the code & CLI
```bash
cd signing-service
npm install -g wrangler
wrangler login              # opens the browser to authorize Cloudflare
```

## Step 2 — Create the database & file storage
```bash
wrangler d1 create estimate-signing      # copy the printed database_id
wrangler r2 bucket create estimate-pdfs
```
Open `wrangler.toml` and paste the `database_id` into the `[[d1_databases]]` block.
Then create the table:
```bash
wrangler d1 execute estimate-signing --remote --file=schema.sql
```

## Step 3 — Set your variables
Edit the `[vars]` block in `wrangler.toml`:
- `SENDER_EMAIL`  → e.g. `EstiMate <sign@yourdomain.com>` (must be on your Resend-verified domain)
- `SIGN_PAGE_URL` → the public URL of the signing page, e.g.
  `https://YOURUSER.github.io/blue-tier-ai-automation-client-ops-kit-site/estimate-app/sign.html`
- `ALLOW_ORIGIN`  → your app's origin, e.g. `https://YOURUSER.github.io`

## Step 4 — Set your secrets
```bash
# A long random string. Generate one, paste it when prompted, and SAVE it
# (you'll also enter it in the app's Settings as the "Signing access token").
wrangler secret put APP_TOKEN

# From resend.com → API Keys
wrangler secret put RESEND_KEY
```
Tip to generate a token: `openssl rand -hex 24`

## Step 5 — Verify your sending domain in Resend
In Resend → **Domains** → add your domain and create the **SPF/DKIM** DNS records it
shows you at your registrar. Wait until it says *Verified*. (Skip and emails will spam-folder.)

## Step 6 — Deploy
```bash
wrangler deploy
```
Wrangler prints your Worker URL, e.g. `https://estimate-signing.YOURNAME.workers.dev`.

## Step 7 — Connect the app
In the EstiMate app → **Settings → Email signing**:
- **Signing service URL** = your Worker URL from Step 6
- **Signing access token** = the `APP_TOKEN` from Step 4
Save.

## Step 8 — Test
1. Open an estimate that has a client **with an email address**.
2. Tap **Send for signature**. The client gets an email with a link.
3. Open the link (try your own email first): review the PDF, check consent, sign, submit.
4. Both you and the client get the signed PDF by email; back in the app, tap
   **Refresh** and the estimate flips to **accepted** with a **Download signed PDF** button.

---

## Files
- `worker.js` — the Worker (all routes + email + audit).
- `schema.sql` — the D1 table.
- `wrangler.toml` — config (fill in the placeholders).

## Routes (reference)
| Route | Who calls it | Auth |
|---|---|---|
| `POST /send` | the app | `Authorization: Bearer APP_TOKEN` |
| `GET /status` | the app | bearer |
| `GET /download` | the app | bearer (or `?token=`) |
| `GET /request` | signing page | per-document token in URL |
| `GET /pdf` | signing page | per-document token |
| `POST /sign` | signing page | per-document token + consent |

## Notes / limits
- Free Cloudflare Worker + D1 + R2 cover a contractor's volume easily and **don't sleep**.
- Resend free = 3,000 emails/month.
- The `APP_TOKEN` lives only in your browser (entered in Settings). It is not in the
  public app code. Keep it secret; rotate by re-running `wrangler secret put APP_TOKEN`
  and updating Settings.
- Want auto-updating status without tapping Refresh? Add a Cloudflare webhook/cron later;
  polling via **Refresh** is the simple default.
