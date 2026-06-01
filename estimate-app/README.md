# EstiMate — Estimates & Invoices PWA

A Joist-style mobile app for tradespeople and freelancers to create, send, and
track client **estimates** and **invoices** from a phone. It's a Progressive Web
App: open it in iPhone Safari, **Share → Add to Home Screen**, and it runs
full-screen with its own icon and works **offline**.

No accounts, no backend, no tracking — all data lives on the device.

## Features

- **Estimates & invoices** with line items (qty × rate), subtotal, discount,
  decimal tax rates, and notes. Totals update live as you type.
- **Clients** — save once, reuse across documents.
- **Estimate → Invoice** in one tap; line items carry over and the estimate is
  marked accepted.
- **Status tracking** — draft / sent / accepted / declined for estimates;
  draft / sent / paid for invoices. Dashboards show open value and outstanding.
- **Send three ways:**
  - **PDF** — generates a clean, text-based PDF on-device (jsPDF).
  - **Share** — hands the PDF to the iOS share sheet (Messages, Mail, WhatsApp…).
  - **Email** — opens a pre-filled email and downloads the PDF to attach.
- **Backup** — export/import all data as JSON to move between devices.
- **Offline-first** via a service worker; installs to the home screen.

## Run it

It's a static site — no build step.

```bash
python3 -m http.server 8000
# then open http://localhost:8000 (use http/https so the service worker + PWA install work)
```

Deploy by serving the folder from any static host (GitHub Pages, Netlify,
Cloudflare Pages, etc.). All asset paths are relative, so it works from a
subpath.

## Project layout

| File | Role |
|------|------|
| `index.html` | App shell + bottom tab bar; loads jsPDF (CDN) and the scripts. |
| `store.js` | All persistence (localStorage) and business logic — clients, documents, totals, estimate→invoice, export/import. Framework-free. |
| `app.js` | Hash-routed UI: renders screens into `#view`, autosaves edits, wires PDF/share/email actions. |
| `pdf.js` | Renders an estimate/invoice to a crisp text-based PDF and returns a Blob/File. |
| `styles.css` | Mobile-first theme with light/dark support and iOS safe-area insets. |
| `manifest.webmanifest`, `sw.js`, `icons/` | PWA install + offline support. |

## Notes & limits

- **Email can't auto-attach** the PDF (a `mailto:` limitation), so the app
  downloads the PDF and pre-fills the message for you to attach. The **Share**
  action *does* attach the PDF directly on iOS.
- Data is **device-local**. Use **Settings → Export** to back up. No sync.
- Tax is a single percentage applied after discount. No per-line tax.
- This is operational tooling, not accounting, tax, or legal software.
