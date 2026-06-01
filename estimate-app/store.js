/* store.js — all persistence + business logic. No framework, no backend.
 * State lives in localStorage under STORE_KEY. Everything is synchronous and
 * device-local: estimates, invoices, clients, and the user's business profile.
 */
(function (global) {
  "use strict";

  const STORE_KEY = "estimate_app_v1";

  const DEFAULT_STATE = {
    business: {
      name: "",
      email: "",
      phone: "",
      address: "",
      taxRate: 0,          // default tax % applied to new documents
      currency: "USD",
      notes: "Thanks for your business!",
      signingUrl: "",      // base URL of the Cloudflare Worker signing backend
      signingToken: ""     // access token the app sends to its own backend (stays in this browser)
    },
    clients: [],           // { id, name, email, phone, address }
    documents: [],         // see makeDocument()
    counters: { estimate: 1000, invoice: 2000 }
  };

  const CURRENCIES = {
    USD: "$", EUR: "€", GBP: "£", CAD: "$", AUD: "$", NZD: "$", INR: "₹"
  };

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return structuredClone(DEFAULT_STATE);
      const parsed = JSON.parse(raw);
      // shallow-merge so new fields added in updates don't break old saves
      const merged = Object.assign(structuredClone(DEFAULT_STATE), parsed, {
        business: Object.assign({}, DEFAULT_STATE.business, parsed.business),
        counters: Object.assign({}, DEFAULT_STATE.counters, parsed.counters)
      });
      // backfill fields added in later versions onto older saved documents
      (merged.documents || []).forEach(d => {
        if (!Array.isArray(d.photos)) d.photos = [];
        if (typeof d.signature === "undefined") d.signature = null;
        if (typeof d.esign === "undefined") d.esign = null;
      });
      return merged;
    } catch (e) {
      console.error("Failed to load state, starting fresh", e);
      return structuredClone(DEFAULT_STATE);
    }
  }

  let state = load();

  function persist() {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  /* ---- Business profile ---- */
  function getBusiness() { return state.business; }
  function saveBusiness(patch) {
    Object.assign(state.business, patch);
    persist();
    return state.business;
  }

  /* ---- Clients ---- */
  function getClients() {
    return [...state.clients].sort((a, b) => a.name.localeCompare(b.name));
  }
  function getClient(id) { return state.clients.find(c => c.id === id) || null; }
  function saveClient(data) {
    if (data.id) {
      const c = getClient(data.id);
      if (c) Object.assign(c, data);
    } else {
      data.id = uid();
      state.clients.push(data);
    }
    persist();
    return data;
  }
  function deleteClient(id) {
    state.clients = state.clients.filter(c => c.id !== id);
    persist();
  }

  /* ---- Documents (estimates + invoices) ---- */
  function makeDocument(type) {
    const num = state.counters[type] || (type === "invoice" ? 2000 : 1000);
    state.counters[type] = num + 1;
    persist();
    return {
      id: uid(),
      type,                         // "estimate" | "invoice"
      number: num,
      clientId: null,
      issueDate: new Date().toISOString().slice(0, 10),
      validDays: type === "estimate" ? 30 : 14, // expiry / due window
      items: [],                    // { id, desc, qty, rate }
      taxRate: state.business.taxRate || 0,
      discount: 0,                  // flat amount off
      notes: state.business.notes || "",
      photos: [],                   // { id, dataUrl, w, h } (downscaled JPEG)
      signature: null,              // { dataUrl, w, h, name, signedAt } (in-person)
      esign: null,                  // remote signing: { documentId, status, signerEmail, sentAt, signedAt }
      status: "draft",              // estimate: draft|sent|accepted|declined
      createdAt: Date.now(),        // invoice:  draft|sent|paid
      paidAt: null,
      sourceEstimateId: null
    };
  }

  function getDocuments(type) {
    let docs = [...state.documents];
    if (type) docs = docs.filter(d => d.type === type);
    return docs.sort((a, b) => b.createdAt - a.createdAt);
  }
  function getDocument(id) { return state.documents.find(d => d.id === id) || null; }

  function createDocument(type) {
    const doc = makeDocument(type);
    state.documents.push(doc);
    persist();
    return doc;
  }
  function saveDocument(doc) {
    const i = state.documents.findIndex(d => d.id === doc.id);
    if (i >= 0) state.documents[i] = doc; else state.documents.push(doc);
    persist();
    return doc;
  }
  function deleteDocument(id) {
    state.documents = state.documents.filter(d => d.id !== id);
    persist();
  }

  /* Convert an accepted estimate into a new invoice, carrying line items over. */
  function convertToInvoice(estimateId) {
    const est = getDocument(estimateId);
    if (!est || est.type !== "estimate") return null;
    const inv = makeDocument("invoice");
    inv.clientId = est.clientId;
    inv.items = est.items.map(it => ({ ...it, id: uid() }));
    inv.taxRate = est.taxRate;
    inv.discount = est.discount;
    inv.notes = est.notes;
    inv.sourceEstimateId = est.id;
    state.documents.push(inv);
    est.status = "accepted";
    persist();
    return inv;
  }

  /* ---- Money math ---- */
  function totals(doc) {
    const subtotal = doc.items.reduce(
      (s, it) => s + (Number(it.qty) || 0) * (Number(it.rate) || 0), 0
    );
    const afterDiscount = Math.max(0, subtotal - (Number(doc.discount) || 0));
    const tax = afterDiscount * ((Number(doc.taxRate) || 0) / 100);
    const total = afterDiscount + tax;
    return { subtotal, discount: Number(doc.discount) || 0, tax, total };
  }

  function currencySymbol() {
    return CURRENCIES[state.business.currency] || "$";
  }
  function money(n) {
    return currencySymbol() + (Number(n) || 0).toFixed(2);
  }

  /* ---- Export / import (backup, and the path to "send to a new repo/device") ---- */
  function exportJSON() { return JSON.stringify(state, null, 2); }
  function importJSON(json) {
    state = Object.assign(structuredClone(DEFAULT_STATE), JSON.parse(json));
    persist();
  }

  global.Store = {
    uid, money, totals, currencySymbol,
    getBusiness, saveBusiness,
    getClients, getClient, saveClient, deleteClient,
    getDocuments, getDocument, createDocument, saveDocument, deleteDocument,
    convertToInvoice,
    exportJSON, importJSON,
    CURRENCIES
  };
})(window);
