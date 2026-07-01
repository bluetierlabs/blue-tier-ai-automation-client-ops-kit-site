/* pdf.js — render an estimate/invoice to a crisp, text-based PDF with jsPDF.
 * Hand-drawn (not html2canvas) so the output is small, selectable, and sharp.
 * Returns a Blob so the caller can download it or hand it to the share sheet.
 */
(function (global) {
  "use strict";

  const M = 48;            // page margin (pt)
  const LINE = "#e2e8f0";  // hairline color
  const INK = "#0f172a";
  const MUTE = "#64748b";
  const BRAND = "#0b3d91";

  function buildPDF(doc) {
    const { jsPDF } = global.jspdf;
    const pdf = new jsPDF({ unit: "pt", format: "letter" });
    const W = pdf.internal.pageSize.getWidth();
    const biz = Store.getBusiness();
    const client = Store.getClient(doc.clientId);
    const t = Store.totals(doc);
    const sym = Store.currencySymbol();
    const fmt = (n) => sym + (Number(n) || 0).toFixed(2);
    const isInvoice = doc.type === "invoice";
    let y = M;

    // Header band
    pdf.setFillColor(BRAND);
    pdf.rect(0, 0, W, 8, "F");

    // Title + number
    pdf.setFont("helvetica", "bold").setFontSize(26).setTextColor(INK);
    pdf.text(isInvoice ? "INVOICE" : "ESTIMATE", M, y + 20);
    pdf.setFont("helvetica", "normal").setFontSize(11).setTextColor(MUTE);
    pdf.text("#" + doc.number, M, y + 38);

    // Business block (right aligned)
    pdf.setFont("helvetica", "bold").setFontSize(13).setTextColor(INK);
    pdf.text(biz.name || "Your Business", W - M, y + 8, { align: "right" });
    pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(MUTE);
    const bizLines = [biz.address, biz.phone, biz.email].filter(Boolean);
    bizLines.forEach((l, i) =>
      pdf.text(String(l), W - M, y + 24 + i * 12, { align: "right" }));

    y += 70;
    pdf.setDrawColor(LINE).line(M, y, W - M, y);
    y += 22;

    // Bill-to + meta
    pdf.setFont("helvetica", "bold").setFontSize(9).setTextColor(MUTE);
    pdf.text(isInvoice ? "BILL TO" : "PREPARED FOR", M, y);
    pdf.setFont("helvetica", "normal").setFontSize(11).setTextColor(INK);
    pdf.text(client ? client.name : "—", M, y + 16);
    pdf.setFontSize(9).setTextColor(MUTE);
    const clLines = client ? [client.address, client.phone, client.email].filter(Boolean) : [];
    clLines.forEach((l, i) => pdf.text(String(l), M, y + 30 + i * 12));

    // Meta (right)
    const dueLabel = isInvoice ? "Due" : "Valid until";
    const due = addDays(doc.issueDate, doc.validDays);
    const meta = [
      ["Date", doc.issueDate],
      [dueLabel, due],
      ["Status", doc.status.toUpperCase()]
    ];
    pdf.setFontSize(9);
    meta.forEach(([k, v], i) => {
      pdf.setTextColor(MUTE).text(k, W - M - 110, y + i * 14, { align: "left" });
      pdf.setTextColor(INK).text(String(v), W - M, y + i * 14, { align: "right" });
    });

    // leave room for up to 3 client lines (address/phone/email) before the table
    y += Math.max(64, 30 + clLines.length * 12 + 16);

    // Items table header
    const cols = { desc: M, qty: W - M - 200, rate: W - M - 120, amt: W - M };
    pdf.setFillColor("#f1f5f9").rect(M, y - 12, W - 2 * M, 22, "F");
    pdf.setFont("helvetica", "bold").setFontSize(9).setTextColor(MUTE);
    pdf.text("DESCRIPTION", cols.desc + 6, y + 2);
    pdf.text("QTY", cols.qty, y + 2, { align: "right" });
    pdf.text("RATE", cols.rate, y + 2, { align: "right" });
    pdf.text("AMOUNT", cols.amt - 6, y + 2, { align: "right" });
    y += 24;

    pdf.setFont("helvetica", "normal").setFontSize(10).setTextColor(INK);
    (doc.items.length ? doc.items : [{ desc: "—", qty: 0, rate: 0 }]).forEach(it => {
      const amount = (Number(it.qty) || 0) * (Number(it.rate) || 0);
      const wrapped = pdf.splitTextToSize(it.desc || "—", cols.qty - cols.desc - 20);
      pdf.text(wrapped, cols.desc + 6, y);
      pdf.text(String(it.qty ?? ""), cols.qty, y, { align: "right" });
      pdf.text(fmt(it.rate), cols.rate, y, { align: "right" });
      pdf.text(fmt(amount), cols.amt - 6, y, { align: "right" });
      y += Math.max(18, wrapped.length * 13 + 5);
      pdf.setDrawColor(LINE).line(M, y - 8, W - M, y - 8);
    });

    // Totals
    y += 8;
    const tx = W - M - 200;
    const row = (label, val, bold) => {
      pdf.setFont("helvetica", bold ? "bold" : "normal");
      pdf.setFontSize(bold ? 13 : 10).setTextColor(bold ? INK : MUTE);
      pdf.text(label, tx, y);
      pdf.setTextColor(INK).text(fmt(val), W - M, y, { align: "right" });
      y += bold ? 22 : 16;
    };
    row("Subtotal", t.subtotal);
    if (t.discount) row("Discount", -t.discount);
    if (doc.taxRate) row("Tax (" + doc.taxRate + "%)", t.tax);
    // divider sits ABOVE the total row (it previously cut through the text)
    y += 6;
    pdf.setDrawColor(BRAND).setLineWidth(1).line(tx, y, W - M, y);
    pdf.setLineWidth(0.2);
    y += 20;
    row(isInvoice ? "Amount Due" : "Total", t.total, true);

    const H = pdf.internal.pageSize.getHeight();
    const ensure = (need) => { if (y + need > H - 60) { pdf.addPage(); y = M; } };

    // Notes
    if (doc.notes) {
      ensure(60);
      y += 18;
      pdf.setFont("helvetica", "bold").setFontSize(9).setTextColor(MUTE).text("NOTES", M, y);
      pdf.setFont("helvetica", "normal").setFontSize(10).setTextColor(INK);
      const n = pdf.splitTextToSize(doc.notes, W - 2 * M);
      pdf.text(n, M, y + 14);
      y += 14 + n.length * 13;
    }

    // Client signature (drawn above a signature line, with name + timestamp)
    if (doc.signature && doc.signature.dataUrl) {
      ensure(120);
      const sig = doc.signature;
      y += 30;
      pdf.setFont("helvetica", "bold").setFontSize(9).setTextColor(MUTE)
         .text("ACCEPTED & SIGNED", M, y);
      const sw = 200;
      const sh = sig.w ? Math.min(64, sw * (sig.h / sig.w)) : 52;
      try { pdf.addImage(sig.dataUrl, "PNG", M, y + 10, sw, sh); } catch (e) {}
      const lineY = y + 10 + sh + 6;
      pdf.setDrawColor(INK).setLineWidth(0.5).line(M, lineY, M + 240, lineY);
      pdf.setFont("helvetica", "normal").setFontSize(10).setTextColor(INK)
         .text(sig.name || "", M, lineY + 14);
      pdf.setFontSize(8).setTextColor(MUTE)
         .text("Signed " + new Date(sig.signedAt).toLocaleString(), M, lineY + 26);
      y = lineY + 30;
    }

    // Photos (2-up grid, paginating onto new pages as needed)
    if (doc.photos && doc.photos.length) {
      const gap = 14, cols = 2;
      const cellW = (W - 2 * M - gap) / cols;
      // keep the "PHOTOS" header on the same page as the first photo
      const first = doc.photos[0];
      const firstH = cellW * (first.w && first.h ? first.h / first.w : 0.75);
      if (y + 26 + 12 + firstH > H - 60) { pdf.addPage(); y = M; }
      y += 26;
      pdf.setFont("helvetica", "bold").setFontSize(9).setTextColor(MUTE).text("PHOTOS", M, y);
      y += 12;
      let col = 0, rowMaxH = 0, rowTopY = y;
      doc.photos.forEach((ph) => {
        const ratio = ph.w && ph.h ? ph.h / ph.w : 0.75;
        const imgH = cellW * ratio;
        if (col === 0 && rowTopY + imgH > H - 60) { pdf.addPage(); rowTopY = M; }
        const x = M + col * (cellW + gap);
        try { pdf.addImage(ph.dataUrl, "JPEG", x, rowTopY, cellW, imgH); } catch (e) {}
        rowMaxH = Math.max(rowMaxH, imgH);
        if (++col === cols) { col = 0; rowTopY += rowMaxH + gap; rowMaxH = 0; }
      });
      y = rowTopY + rowMaxH + 10;
    }

    // Footer on every page
    const pages = pdf.internal.getNumberOfPages();
    for (let p = 1; p <= pages; p++) {
      pdf.setPage(p);
      pdf.setFontSize(8).setTextColor(MUTE);
      pdf.text("Generated with EstiMate", W / 2, H - 24, { align: "center" });
    }

    return pdf;
  }

  function addDays(iso, days) {
    const d = new Date(iso);
    d.setDate(d.getDate() + (Number(days) || 0));
    return d.toISOString().slice(0, 10);
  }

  function fileName(doc) {
    const client = Store.getClient(doc.clientId);
    const who = client ? client.name.replace(/[^a-z0-9]+/gi, "-") : "client";
    return `${doc.type}-${doc.number}-${who}.pdf`;
  }

  global.PDF = {
    blob(doc) { return buildPDF(doc).output("blob"); },
    download(doc) { buildPDF(doc).save(fileName(doc)); },
    file(doc) {
      return new File([buildPDF(doc).output("blob")], fileName(doc), { type: "application/pdf" });
    },
    // raw base64 (no data: prefix) — used when POSTing the PDF to the signing proxy
    base64(doc) { return buildPDF(doc).output("datauristring").split(",")[1]; },
    fileName
  };
})(window);
