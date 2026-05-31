# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A single-page static marketing/product site for Blue Tier Labs' "AI Automation Client Ops Kit" ($49 digital product). It is published via **GitHub Pages** from the `main` branch and sells through a **Lemon Squeezy** hosted checkout.

- Live URL: https://bluetierlabs.github.io/blue-tier-ai-automation-client-ops-kit-site/
- Checkout: https://bluetierholding.lemonsqueezy.com/checkout/buy/81d8ac61-d23e-44b4-bd26-a139d5fc1159

## Architecture

There is no framework, build step, package manager, or test suite. The entire site is three artifacts in the repo root plus one image:

- `index.html` — all page content (hero, problem statement, 6 module cards, audience fit, operating-boundary note, buy section, footer). Sections are plain semantic HTML organized as `<section>` blocks; navigation between them is via in-page anchors (`#inside`, `#buy`).
- `styles.css` — all styling. A dark theme driven by CSS custom properties in `:root` (`--bg`, `--panel`, `--cyan`, `--lime`, `--orange`, etc.). Layout uses CSS grid with a single responsive breakpoint at `max-width: 880px` that collapses multi-column grids to one column.
- `assets/ai-automation-client-ops-kit-cover.png` — the product cover image, also used as the Open Graph / Twitter card image.

The only external dependency is the Lemon Squeezy overlay script (`https://assets.lemonsqueezy.com/lemon.js`, loaded `defer` at the end of `index.html`). Checkout buttons opt into the embedded overlay via the `lemonsqueezy-button` class and the `?embed=1` query param on the checkout URL — keep both when adding or editing buy links, or the overlay falls back to a full-page redirect.

## Working in this repo

- **Preview:** open `index.html` directly in a browser, or serve the root (e.g. `python3 -m http.server`) to test the Lemon Squeezy script against an `http(s)` origin.
- **Deploy:** there is no build. Pushing to `main` publishes via GitHub Pages. Per the branch rules, develop on the assigned feature branch and open a PR rather than pushing to `main` directly.
- Asset paths are **relative** (`assets/...`, `styles.css`) so the site works under the GitHub Pages project subpath. Do not switch to root-absolute (`/...`) paths.
- When changing copy or links, update the matching SEO/social metadata in `<head>` (`<title>`, `meta description`, `og:*`, `twitter:*`, `canonical`) so they stay consistent with the visible content.

## Product/content conventions

- The footer disclaimer states this is operational support material, **not** legal, compliance, security, tax, financial, or other regulated professional advice. Preserve this framing in any copy changes.
- The "Safe operating boundary" section asserts the kit references where credentials live and does **not** store secrets (passwords, API keys, private keys, payment or customer data). Keep messaging aligned with that claim.
