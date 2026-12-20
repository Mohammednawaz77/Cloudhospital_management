import { Injectable } from '@nestjs/common';
import * as PDFDocument from 'pdfkit';
import { PrismaService } from '../../prisma/prisma.service';
import { formatAmountInWords } from '../utils/amount-in-words';

@Injectable()
export class PdfService {
  constructor(private readonly prisma: PrismaService) {}

  private async getHospitalBranding() {
    const h = await this.prisma.hospitalSetting.findFirst();
    return {
      name: h?.hospitalName ?? 'CloudHospital Care Center',
      tagline: h?.tagline ?? 'Hospital Management & Operations ERP',
      address: [h?.addressLine1, h?.city, h?.state, h?.postalCode]
        .filter(Boolean)
        .join(', '),
      phone: h?.phone ?? '+91-80-4000-1000',
      reg: h?.registrationNumber ?? 'REG-CH-2026',
      currency: h?.currencySymbol ?? '₹',
    };
  }

  private renderHeader(doc: PDFKit.PDFDocument, branding: Awaited<ReturnType<PdfService['getHospitalBranding']>>, title: string) {
    doc.rect(0, 0, doc.page.width, 82).fill('#0B1F3A');
    doc.fillColor('#FFFFFF').fontSize(18).font('Helvetica-Bold').text(branding.name, 40, 20);
    doc.fontSize(9).font('Helvetica').fillColor('#CBD5E1').text(branding.address, 40, 42);
    doc.text(`Phone: ${branding.phone}  |  Reg: ${branding.reg}`, 40, 55);

    doc.fillColor('#FFFFFF').fontSize(13).font('Helvetica-Bold').text(title, 40, 26, {
      align: 'right',
      width: doc.page.width - 80,
    });

    doc.fillColor('#0F172A').moveDown(2);
    doc.y = 100;
  }

  private renderFooter(doc: PDFKit.PDFDocument, note: string) {
    const y = doc.page.height - 50;
    doc.moveTo(40, y - 10).lineTo(doc.page.width - 40, y - 10).strokeColor('#CBD5E1').stroke();
    doc.fontSize(8).fillColor('#64748B').text(note, 40, y, {
      align: 'center',
      width: doc.page.width - 80,
    });
  }

  async generateLabReportPdf(order: {
    orderNumber: string;
    orderedAt: Date;
    patient: { patientCode: string; firstName: string; lastName: string; gender: string; ageYears: number | null; phone: string };
    items: Array<{
      labTest: { name: string; code: string; sampleType: string };
      results: Array<{
        status: string;
        technicianNotes: string | null;
        parameters: Array<{
          value: string;
          unit: string | null;
          referenceRange: string | null;
          abnormalFlag: string | null;
          labTestParameter: {
            name: string;
            unit?: string | null;
            referenceRange?: string | null;
            normalMin?: { toString(): string } | number | string | null;
            normalMax?: { toString(): string } | number | string | null;
          };
        }>;
        verifications: Array<{ decision: string; verifiedAt: Date; comments: string | null }>;
      }>;
    }>;
  }): Promise<Buffer> {
    const branding = await this.getHospitalBranding();
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      this.renderHeader(doc, branding, 'LABORATORY REPORT');

      // Patient box
      doc.fontSize(10).font('Helvetica-Bold').text(`Order No: ${order.orderNumber}`, 40, doc.y);
      doc.font('Helvetica').text(`Date: ${new Date(order.orderedAt).toLocaleString()}`, 350, doc.y - 12);
      doc.moveDown(0.5);
      doc.text(`Patient: ${order.patient.firstName} ${order.patient.lastName} (${order.patient.patientCode})`);
      doc.text(`Age / Gender: ${order.patient.ageYears ?? 'N/A'} yrs / ${order.patient.gender}   |   Phone: ${order.patient.phone}`);
      doc.moveDown(1);

      for (const item of order.items) {
        doc.rect(40, doc.y, doc.page.width - 80, 22).fill('#EFF6FF');
        doc.fillColor('#0B1F3A').fontSize(11).font('Helvetica-Bold')
          .text(`${item.labTest.name} (${item.labTest.code}) - Sample: ${item.labTest.sampleType}`, 46, doc.y + 6);
        doc.y += 28;

        const latestResult = item.results[0];
        if (!latestResult) {
          doc.fillColor('#64748B').fontSize(9).font('Helvetica').text('Results pending.', 46, doc.y);
          doc.moveDown(1);
          continue;
        }

        // Table header (mirrors the printed LabReportPrintSheet columns)
        doc.fillColor('#334155').fontSize(9).font('Helvetica-Bold');
        const y0 = doc.y;
        doc.text('Parameter', 46, y0);
        doc.text('Result', 200, y0);
        doc.text('Unit', 264, y0);
        doc.text('Reference Range', 318, y0);
        doc.text('Min', 414, y0);
        doc.text('Max', 458, y0);
        doc.text('Flag', 502, y0);
        doc.moveTo(40, y0 + 14).lineTo(doc.page.width - 40, y0 + 14).strokeColor('#CBD5E1').stroke();
        doc.y = y0 + 18;

        const fmtRange = (v: { toString(): string } | number | string | null | undefined) => {
          if (v === null || v === undefined || v === '') return '-';
          const n = Number(v.toString());
          return Number.isFinite(n) ? String(n) : String(v);
        };

        doc.font('Helvetica').fontSize(9);
        for (const p of latestResult.parameters) {
          const rowY = doc.y;
          doc.fillColor('#0F172A').text(p.labTestParameter.name, 46, rowY, { width: 148 });
          doc.font('Helvetica-Bold').text(p.value, 200, rowY, { width: 60 });
          doc.font('Helvetica').text(p.labTestParameter.unit || p.unit || '-', 264, rowY, { width: 50 });
          doc.text(p.labTestParameter.referenceRange || p.referenceRange || '-', 318, rowY, { width: 94 });
          doc.text(fmtRange(p.labTestParameter.normalMin), 414, rowY, { width: 40 });
          doc.text(fmtRange(p.labTestParameter.normalMax), 458, rowY, { width: 40 });
          const flagLabel =
            p.abnormalFlag === 'CRITICAL'
              ? 'Critical'
              : p.abnormalFlag === 'HIGH'
                ? 'High'
                : p.abnormalFlag === 'LOW'
                  ? 'Low'
                  : 'Normal';
          const flagColor =
            p.abnormalFlag === 'CRITICAL'
              ? '#B91C1C'
              : p.abnormalFlag === 'HIGH'
                ? '#DC2626'
                : p.abnormalFlag === 'LOW'
                  ? '#D97706'
                  : '#059669';
          doc.fillColor(flagColor).text(flagLabel, 502, rowY);
          doc.y = rowY + 16;
        }

        const ver = latestResult.verifications[0];
        doc.moveDown(0.5);
        doc.fillColor('#475569').fontSize(8)
          .text(`Report Status: ${latestResult.status}${ver ? ` | Verified (${ver.decision}) on ${new Date(ver.verifiedAt).toLocaleString()}` : ''}`, 46);
        doc.moveDown(1);
      }

      this.renderFooter(doc, 'Disclaimer: Laboratory results should be correlated clinically by a qualified physician. Generated by CloudHospital ERP.');
      doc.end();
    });
  }

  async generateInvoicePdf(invoice: {
    invoiceNumber: string;
    invoiceType: string;
    issuedAt: Date;
    subtotal: { toString(): string };
    discount: { toString(): string };
    taxAmount: { toString(): string };
    totalAmount: { toString(): string };
    paidAmount: { toString(): string };
    creditedAmount?: { toString(): string };
    status: string;
    patient: { patientCode: string; firstName: string; lastName: string; phone: string };
    items: Array<{ description: string; quantity: number; unitPrice: { toString(): string }; lineTotal: { toString(): string } }>;
    duplicate?: boolean;
  }): Promise<Buffer> {
    const branding = await this.getHospitalBranding();
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      this.renderHeader(doc, branding, `${invoice.invoiceType} INVOICE`);

      if (invoice.duplicate) {
        doc.rect(0, 84, doc.page.width, 26).fill('#B91C1C');
        doc.fillColor('#FFFFFF').fontSize(12).font('Helvetica-Bold')
          .text('DUPLICATE COPY', 0, 90, { align: 'center', width: doc.page.width });
        doc.y = 124;
      }

      doc.fontSize(10).font('Helvetica-Bold').text(`Invoice No: ${invoice.invoiceNumber}`, 40, doc.y);
      doc.font('Helvetica').text(`Date: ${new Date(invoice.issuedAt).toLocaleString()}`, 350, doc.y - 12);
      doc.text(`Status: ${invoice.status}`, 40, doc.y + 4);
      doc.moveDown(0.5);
      doc.text(`Patient: ${invoice.patient.firstName} ${invoice.patient.lastName} (${invoice.patient.patientCode}) | Phone: ${invoice.patient.phone}`);
      doc.moveDown(1);

      const y0 = doc.y;
      doc.rect(40, y0, doc.page.width - 80, 20).fill('#F1F5F9');
      doc.fillColor('#0F172A').fontSize(9).font('Helvetica-Bold');
      doc.text('Description', 46, y0 + 6);
      doc.text('Qty', 340, y0 + 6);
      doc.text('Unit Price', 390, y0 + 6);
      doc.text('Total', 480, y0 + 6);
      doc.y = y0 + 26;

      doc.font('Helvetica').fontSize(9);
      for (const item of invoice.items) {
        const ry = doc.y;
        doc.text(item.description, 46, ry, { width: 280 });
        doc.text(String(item.quantity), 340, ry);
        doc.text(`${branding.currency}${item.unitPrice.toString()}`, 390, ry);
        doc.text(`${branding.currency}${item.lineTotal.toString()}`, 480, ry);
        doc.y = ry + 18;
      }

      doc.moveDown(1);
      doc.moveTo(320, doc.y).lineTo(doc.page.width - 40, doc.y).strokeColor('#CBD5E1').stroke();
      doc.moveDown(0.5);
      doc.fontSize(10);
      doc.text(`Subtotal: ${branding.currency}${invoice.subtotal.toString()}`, 340);
      doc.text(`Discount: ${branding.currency}${invoice.discount.toString()}`, 340);
      doc.text(`Tax: ${branding.currency}${invoice.taxAmount.toString()}`, 340);
      doc.font('Helvetica-Bold').text(`Total: ${branding.currency}${invoice.totalAmount.toString()}`, 340);
      doc.font('Helvetica').text(`Paid: ${branding.currency}${invoice.paidAmount.toString()}`, 340);
      doc.text(`Credits: ${branding.currency}${invoice.creditedAmount ? invoice.creditedAmount.toString() : '0.00'}`, 340);
      const balance = Math.max(
        0,
        Number(invoice.totalAmount) - Number(invoice.paidAmount) - (invoice.creditedAmount ? Number(invoice.creditedAmount) : 0),
      );
      doc.font('Helvetica-Bold').text(`Balance Due: ${branding.currency}${balance.toFixed(2)}`, 340);
      doc.moveDown(0.6);
      doc.fontSize(9).fillColor('#334155')
        .text(`Amount in words: ${formatAmountInWords(Number(invoice.totalAmount))}`, 40);

      this.renderFooter(doc, `Thank you for choosing ${branding.name}. Computer-generated invoice.${invoice.duplicate ? ' (Duplicate copy)' : ''}`);
      doc.end();
    });
  }

  async generateInvoiceHtml(invoice: {
    id: string;
    invoiceNumber: string;
    invoiceType: string;
    issuedAt: Date;
    subtotal: { toString(): string };
    discount: { toString(): string };
    taxAmount: { toString(): string };
    totalAmount: { toString(): string };
    paidAmount: { toString(): string };
    creditedAmount?: { toString(): string };
    status: string;
    patient: { patientCode: string; firstName: string; lastName: string; phone: string | null };
    items: Array<{ description: string; quantity: number; unitPrice: { toString(): string }; lineTotal: { toString(): string } }>;
    payments?: Array<{ receiptNumber: string; amount: { toString(): string }; referenceNo: string | null; paidAt: Date; paymentMethod: { name: string } }>;
    creditNotes?: Array<{ creditNoteNumber: string; amount: { toString(): string }; reason: string; createdAt: Date }>;
    duplicate?: boolean;
  }): Promise<string> {
    const h = await this.prisma.hospitalSetting.findFirst();
    const currency = h?.currencySymbol ?? '₹';
    const branding = {
      name: h?.hospitalName ?? 'CloudHospital Care Center',
      tagline: h?.tagline ?? 'Hospital Management & Operations ERP',
      address: [h?.addressLine1, h?.addressLine2, h?.city, h?.state, h?.postalCode, h?.country].filter(Boolean).join(', '),
      phone: h?.phone ?? '+91-80-4000-1000',
      email: h?.email ?? '',
      reg: h?.registrationNumber ?? 'REG-CH-2026',
      logoUrl: h?.logoUrl ?? null,
    };
    const credited = invoice.creditedAmount ? Number(invoice.creditedAmount) : 0;
    const total = Number(invoice.totalAmount);
    const paid = Number(invoice.paidAmount);
    const balance = Math.max(0, total - paid - credited);
    const payments = invoice.payments ?? [];
    const credits = invoice.creditNotes ?? [];

    const esc = (v: unknown) =>
      String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

    const rows = invoice.items
      .map(
        (i) =>
          `<tr><td>${esc(i.description)}</td><td class="num">${i.quantity}</td><td class="num">${currency}${i.unitPrice.toString()}</td><td class="num">${currency}${i.lineTotal.toString()}</td></tr>`,
      )
      .join('');

    const paymentRows = payments
      .map(
        (p) =>
          `<tr><td>${esc(p.receiptNumber)}</td><td>${esc(p.paymentMethod.name)}</td><td>${esc(p.referenceNo || '-')}</td><td class="num">${currency}${p.amount.toString()}</td><td>${new Date(p.paidAt).toLocaleString()}</td></tr>`,
      )
      .join('');

    const creditRows = credits
      .map(
        (c) =>
          `<tr><td>${esc(c.creditNoteNumber)}</td><td>${esc(c.reason)}</td><td class="num">-${currency}${c.amount.toString()}</td><td>${new Date(c.createdAt).toLocaleString()}</td></tr>`,
      )
      .join('');

    return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${esc(invoice.invoiceNumber)}</title>
<style>
  :root { --navy: #0B1F3A; --line: #cbd5e1; --muted: #64748b; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Helvetica, Arial, sans-serif; color: #0f172a; margin: 0; background: #e2e8f0; }
  .toolbar { position: sticky; top: 0; z-index: 10; display: flex; gap: 8px; justify-content: flex-end; padding: 10px 16px; background: #0f172a; }
  .toolbar button { border: 0; border-radius: 6px; padding: 8px 14px; font-size: 14px; font-weight: 600; cursor: pointer; }
  .btn-print { background: #2563eb; color: #fff; }
  .btn-download { background: #ffffff; color: #0f172a; text-decoration: none; padding: 8px 14px; border-radius: 6px; font-weight: 600; font-size: 14px; }
  .btn-close { background: #475569; color: #fff; }
  .page { background: #fff; max-width: 900px; margin: 24px auto; padding: 40px; box-shadow: 0 10px 30px rgba(15,23,42,.15); }
  .header { display: flex; justify-content: space-between; gap: 24px; border-bottom: 3px solid var(--navy); padding-bottom: 16px; }
  .brand { display: flex; gap: 14px; align-items: flex-start; }
  .logo { width: 72px; height: 72px; object-fit: contain; }
  .hosp-name { font-size: 20px; font-weight: 800; color: var(--navy); margin: 0; }
  .hosp-sub { font-size: 12px; color: var(--muted); margin: 2px 0; }
  .doc-title { text-align: right; }
  .doc-title h2 { margin: 0; font-size: 22px; letter-spacing: 1px; }
  .duplicate { display: inline-block; margin-top: 8px; background: #b91c1c; color: #fff; font-size: 12px; font-weight: 800; letter-spacing: 1px; padding: 4px 10px; border-radius: 4px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 32px; margin: 18px 0; font-size: 13px; }
  .meta strong { display: inline-block; min-width: 130px; color: var(--muted); }
  .section-title { font-size: 14px; font-weight: 800; color: var(--navy); margin: 22px 0 8px; text-transform: uppercase; letter-spacing: .5px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { padding: 8px 10px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
  th { background: #f1f5f9; font-size: 12px; text-transform: uppercase; color: #334155; }
  .num { text-align: right; white-space: nowrap; }
  .totals { width: 320px; margin-left: auto; font-size: 13px; margin-top: 8px; }
  .totals td { border: 0; padding: 5px 10px; }
  .totals tr.total td { font-weight: 800; font-size: 15px; border-top: 2px solid var(--navy); }
  .words { margin-top: 14px; font-size: 13px; font-style: italic; }
  .payments { font-size: 12px; }
  .sign { display: flex; justify-content: space-between; margin-top: 60px; font-size: 12px; color: var(--muted); }
  .sign .line { border-top: 1px solid #334155; width: 240px; padding-top: 6px; text-align: center; }
  .footer-note { margin-top: 28px; font-size: 11px; color: var(--muted); text-align: center; }
  @media print {
    body { background: #fff; }
    .toolbar { display: none !important; }
    .page { box-shadow: none; margin: 0; padding: 0; max-width: none; }
    tr, .section-title { break-inside: avoid; }
    @page { size: A4; margin: 14mm; }
  }
</style>
</head>
<body>
<div class="toolbar">
  <button class="btn-close" onclick="window.close()">Close</button>
  <a class="btn-download" href="/api/v1/billing/invoices/${esc(invoice.id)}/pdf?duplicate=${invoice.duplicate ? 'true' : 'false'}">Download PDF</a>
  <button class="btn-print" onclick="window.print()">Print / Save as PDF</button>
</div>
<div class="page">
  <div class="header">
    <div class="brand">
      ${branding.logoUrl ? `<img class="logo" src="${esc(branding.logoUrl)}" alt="logo" />` : ''}
      <div>
        <p class="hosp-name">${esc(branding.name)}</p>
        <p class="hosp-sub">${esc(branding.tagline)}</p>
        <p class="hosp-sub">${esc(branding.address)}</p>
        <p class="hosp-sub">Phone: ${esc(branding.phone)}${branding.email ? ` | Email: ${esc(branding.email)}` : ''} | Reg: ${esc(branding.reg)}</p>
      </div>
    </div>
    <div class="doc-title">
      <h2>INVOICE</h2>
      <div class="duplicate">${invoice.duplicate ? 'DUPLICATE COPY' : ''}</div>
    </div>
  </div>

  <div class="meta">
    <div><strong>Invoice No:</strong> ${esc(invoice.invoiceNumber)}</div>
    <div><strong>Invoice Type:</strong> ${esc(invoice.invoiceType)}</div>
    <div><strong>Date:</strong> ${new Date(invoice.issuedAt).toLocaleString()}</div>
    <div><strong>Status:</strong> ${esc(invoice.status)}</div>
    <div><strong>Patient:</strong> ${esc(invoice.patient.firstName)} ${esc(invoice.patient.lastName)} (${esc(invoice.patient.patientCode)})</div>
    <div><strong>Phone:</strong> ${esc(invoice.patient.phone || '-')}</div>
  </div>

  <div class="section-title">Services / Items</div>
  <table>
    <thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Unit Price</th><th class="num">Total</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>

  <table class="totals">
    <tr><td>Subtotal</td><td class="num">${currency}${invoice.subtotal.toString()}</td></tr>
    <tr><td>Discount</td><td class="num">-${currency}${invoice.discount.toString()}</td></tr>
    <tr><td>Tax</td><td class="num">${currency}${invoice.taxAmount.toString()}</td></tr>
    ${credits.length ? `<tr><td>Credits</td><td class="num">-${currency}${credited.toFixed(2)}</td></tr>` : ''}
    <tr class="total"><td>Total</td><td class="num">${currency}${invoice.totalAmount.toString()}</td></tr>
    <tr><td>Paid</td><td class="num">${currency}${invoice.paidAmount.toString()}</td></tr>
    <tr><td>Balance Due</td><td class="num">${currency}${balance.toFixed(2)}</td></tr>
  </table>
  <div class="words">Amount in words: ${formatAmountInWords(total)}</div>

  ${payments.length ? `
  <div class="section-title">Payments Received</div>
  <table class="payments">
    <thead><tr><th>Receipt</th><th>Method</th><th>Reference</th><th class="num">Amount</th><th>Date</th></tr></thead>
    <tbody>${paymentRows}</tbody>
  </table>` : ''}
  ${credits.length ? `
  <div class="section-title">Credit Notes</div>
  <table class="payments">
    <thead><tr><th>Credit Note</th><th>Reason</th><th class="num">Amount</th><th>Date</th></tr></thead>
    <tbody>${creditRows}</tbody>
  </table>` : ''}

  <div class="sign">
    <div class="line">Receiver / Signature</div>
    <div class="line">Authorised Signatory</div>
  </div>
  <div class="footer-note">Thank you for choosing ${esc(branding.name)}. This is a computer-generated ${invoice.duplicate ? 'duplicate ' : ''}invoice.</div>
</div>
<script>
  window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 250); });
</script>
</body>
</html>`;
  }

  async generateReceiptPdf(payment: {
    receiptNumber: string;
    amount: { toString(): string };
    paidAt: Date;
    referenceNo: string | null;
    receiptSnapshotJson?: unknown;
    paymentMethod: { name: string };
    appointment?: {
      appointmentCode: string;
      scheduledAt: Date;
      department: { name: string };
      doctor: {
        qualification: string;
        specialization: string;
        consultationFee: { toString(): string };
        staff: { firstName: string; lastName: string };
      };
    } | null;
    invoice: {
      invoiceNumber: string;
      subtotal?: { toString(): string };
      discount?: { toString(): string };
      totalAmount: { toString(): string };
      paidAmount: { toString(): string };
      status?: string;
      patient: { patientCode: string; firstName: string; lastName: string; phone: string };
    };
  }): Promise<Buffer> {
    const branding = await this.getHospitalBranding();
    const snap = (payment.receiptSnapshotJson && typeof payment.receiptSnapshotJson === 'object'
      ? payment.receiptSnapshotJson
      : null) as Record<string, unknown> | null;

    const doctorName =
      (snap?.doctorName as string) ||
      (payment.appointment
        ? `Dr. ${payment.appointment.doctor.staff.firstName} ${payment.appointment.doctor.staff.lastName}`
        : null);
    const doctorQual =
      (snap?.doctorQualification as string) ||
      payment.appointment?.doctor.qualification ||
      null;
    const doctorSpec =
      (snap?.doctorSpecialization as string) ||
      payment.appointment?.doctor.specialization ||
      null;
    const departmentName =
      (snap?.departmentName as string) ||
      payment.appointment?.department.name ||
      null;
    const apptCode =
      (snap?.appointmentCode as string) ||
      payment.appointment?.appointmentCode ||
      null;
    const scheduledAt =
      (snap?.scheduledAt as string) ||
      (payment.appointment ? payment.appointment.scheduledAt.toISOString() : null);

    const totalAmt = Number(snap?.totalAmount ?? payment.invoice.totalAmount.toString());
    const paidAmt = Number(snap?.amountPaid ?? payment.amount.toString());
    const totalPaidOnInv = Number(snap?.totalPaidOnInvoice ?? payment.invoice.paidAmount.toString());
    const outstanding = Math.max(0, totalAmt - totalPaidOnInv);
    const discountAmt = Number(snap?.discount ?? payment.invoice.discount?.toString() ?? 0);
    const consultFee = snap?.consultationFee != null ? Number(snap.consultationFee) : null;
    const otherCharges = snap?.otherCharges != null ? Number(snap.otherCharges) : 0;
    const payStatus =
      (snap?.paymentStatus as string) ||
      payment.invoice.status ||
      (outstanding <= 0 ? 'PAID' : 'PARTIAL');

    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      this.renderHeader(
        doc,
        branding,
        apptCode ? 'APPOINTMENT & PAYMENT RECEIPT' : 'PAYMENT RECEIPT',
      );

      doc.fontSize(10).font('Helvetica-Bold').text(`Receipt No: ${payment.receiptNumber}`, 40, doc.y);
      doc.font('Helvetica').text(`Date: ${new Date(payment.paidAt).toLocaleString()}`, 340, doc.y - 12);
      doc.text(`Invoice Ref: ${payment.invoice.invoiceNumber}`, 40, doc.y + 4);
      if (apptCode) {
        doc.text(`Appointment No: ${apptCode}`, 340, doc.y - 12);
      }
      doc.moveDown(0.8);

      doc.rect(40, doc.y, doc.page.width - 80, doctorName ? 72 : 42).fill('#F8FAFC');
      doc.fillColor('#0F172A').fontSize(10).font('Helvetica-Bold')
        .text(`Patient: ${payment.invoice.patient.firstName} ${payment.invoice.patient.lastName} (${payment.invoice.patient.patientCode})`, 48, doc.y + 8);
      doc.font('Helvetica').fontSize(9)
        .text(`Phone: ${payment.invoice.patient.phone}`, 48, doc.y + 2);
      if (doctorName) {
        doc.font('Helvetica-Bold').fontSize(10)
          .text(`Doctor: ${doctorName}`, 48, doc.y + 6);
        doc.font('Helvetica').fontSize(9).text(
          `${[doctorQual, doctorSpec].filter(Boolean).join(' • ')}${departmentName ? `  |  Dept: ${departmentName}` : ''}`,
          48,
          doc.y + 2,
        );
        if (scheduledAt) {
          doc.text(`Appointment Date & Time: ${new Date(scheduledAt).toLocaleString()}`, 48, doc.y + 2);
        }
      }
      doc.y += 18;

      doc.moveDown(0.5);
      doc.fontSize(10).font('Helvetica-Bold').text('Billing Summary', 40);
      doc.moveTo(40, doc.y + 2).lineTo(doc.page.width - 40, doc.y + 2).strokeColor('#CBD5E1').stroke();
      doc.moveDown(0.6);

      doc.font('Helvetica').fontSize(9);
      if (consultFee !== null) {
        doc.text(`Consultation Fee: ${branding.currency}${consultFee.toFixed(2)}`, 40);
      }
      if (otherCharges > 0) {
        doc.text(`Other Charges: ${branding.currency}${otherCharges.toFixed(2)}`, 40);
      }
      if (discountAmt > 0) {
        doc.text(`Discount: -${branding.currency}${discountAmt.toFixed(2)}`, 40);
      }
      doc.font('Helvetica-Bold').text(`Total Amount: ${branding.currency}${totalAmt.toFixed(2)}`, 40);
      doc.fillColor('#059669').text(`Amount Paid (This Receipt): ${branding.currency}${paidAmt.toFixed(2)}`, 40);
      doc.fillColor('#0F172A').font('Helvetica')
        .text(`Outstanding Balance: ${branding.currency}${outstanding.toFixed(2)}`, 40);
      doc.text(
        `Payment Method: ${payment.paymentMethod.name}${payment.referenceNo ? ` (Ref: ${payment.referenceNo})` : ''}  |  Status: ${payStatus}`,
        40,
      );

      this.renderFooter(doc, `Official Receipt — ${branding.name}`);
      doc.end();
    });
  }

  async generateDischargeSummaryPdf(admission: {
    admissionNumber: string;
    admittedAt: Date;
    dischargedAt: Date | null;
    admissionReason: string;
    dischargeSummary: string | null;
    patient: { patientCode: string; firstName: string; lastName: string; gender: string; ageYears: number | null; phone: string };
    attendingDoc: { staff: { firstName: string; lastName: string }; specialization: string };
  }): Promise<Buffer> {
    const branding = await this.getHospitalBranding();
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      this.renderHeader(doc, branding, 'DISCHARGE SUMMARY');
      doc.fontSize(10).font('Helvetica-Bold').text(`Admission No: ${admission.admissionNumber}`);
      doc.font('Helvetica').text(`Patient: ${admission.patient.firstName} ${admission.patient.lastName} (${admission.patient.patientCode})`);
      doc.text(`Age / Gender: ${admission.patient.ageYears ?? 'N/A'} yrs / ${admission.patient.gender} | Phone: ${admission.patient.phone}`);
      doc.text(`Attending Doctor: Dr. ${admission.attendingDoc.staff.firstName} ${admission.attendingDoc.staff.lastName} (${admission.attendingDoc.specialization})`);
      doc.text(`Admitted: ${new Date(admission.admittedAt).toLocaleString()} | Discharged: ${admission.dischargedAt ? new Date(admission.dischargedAt).toLocaleString() : 'Active'}`);
      doc.moveDown(1);
      doc.font('Helvetica-Bold').text('Admission Reason / Diagnosis:');
      doc.font('Helvetica').text(admission.admissionReason);
      doc.moveDown(1);
      doc.font('Helvetica-Bold').text('Discharge Summary & Follow-up Instructions:');
      doc.font('Helvetica').text(admission.dischargeSummary || 'No summary notes recorded.');

      this.renderFooter(doc, `CloudHospital IPD Discharge Summary — ${branding.name}`);
      doc.end();
    });
  }

  async generateReportPdf(title: string, columns: string[], rows: string[][]): Promise<Buffer> {
    const branding = await this.getHospitalBranding();
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4', layout: 'landscape' });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      this.renderHeader(doc, branding, title.toUpperCase());
      doc.fontSize(9).font('Helvetica').text(`Generated: ${new Date().toLocaleString()} | Total Rows: ${rows.length}`);
      doc.moveDown(0.8);

      const colWidth = Math.floor((doc.page.width - 80) / Math.max(columns.length, 1));
      const y0 = doc.y;
      doc.rect(40, y0, doc.page.width - 80, 20).fill('#F1F5F9');
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8);
      columns.forEach((c, idx) => doc.text(c, 44 + idx * colWidth, y0 + 6, { width: colWidth - 6 }));
      doc.y = y0 + 24;

      doc.font('Helvetica').fontSize(8);
      for (const row of rows.slice(0, 40)) {
        if (doc.y > doc.page.height - 70) {
          doc.addPage();
          doc.y = 40;
        }
        const ry = doc.y;
        row.forEach((cell, idx) => doc.text(String(cell ?? ''), 44 + idx * colWidth, ry, { width: colWidth - 6 }));
        doc.y = ry + 16;
      }

      this.renderFooter(doc, `Operational Report — ${branding.name}`);
      doc.end();
    });
  }

  async generatePrescriptionPdf(rx: {
    id: string;
    createdAt: Date;
    notes: string | null;
    patient: {
      patientCode: string;
      firstName: string;
      lastName: string;
      gender: string;
      ageYears: number | null;
      phone: string;
    };
    consultation: {
      chiefComplaint: string;
      diagnosis: string | null;
      treatmentPlan: string | null;
      followUpDate: Date | null;
      vitalsJson: unknown;
      doctor: {
        qualification: string;
        specialization: string;
        registrationNumber: string | null;
        staff: { firstName: string; lastName: string };
        department: { name: string };
      };
    };
    items: Array<{
      medicineName: string;
      dosage: string;
      frequency: string;
      duration: string;
      quantity: number;
      instructions: string | null;
    }>;
  }): Promise<Buffer> {
    const branding = await this.getHospitalBranding();
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      this.renderHeader(doc, branding, 'CLINICAL PRESCRIPTION');

      const doctor = rx.consultation.doctor;
      doc.fontSize(11).font('Helvetica-Bold')
        .text(`Dr. ${doctor.staff.firstName} ${doctor.staff.lastName}`, 40, doc.y);
      doc.fontSize(9).font('Helvetica').fillColor('#475569')
        .text(
          `${doctor.qualification} • ${doctor.specialization} (${doctor.department.name})${
            doctor.registrationNumber ? `  |  Reg: ${doctor.registrationNumber}` : ''
          }`,
          40,
        );
      doc.text(`Date: ${new Date(rx.createdAt).toLocaleString()}`, 40);
      doc.moveDown(0.6);

      doc.rect(40, doc.y, doc.page.width - 80, 44).fill('#F8FAFC');
      doc.fillColor('#0F172A').fontSize(10).font('Helvetica-Bold')
        .text(
          `Patient: ${rx.patient.firstName} ${rx.patient.lastName} (${rx.patient.patientCode})`,
          48,
          doc.y + 8,
        );
      doc.font('Helvetica').fontSize(9)
        .text(
          `Age / Gender: ${rx.patient.ageYears ?? 'N/A'} yrs / ${rx.patient.gender}  |  Phone: ${rx.patient.phone}`,
          48,
          doc.y + 3,
        );
      doc.y += 18;

      doc.moveDown(0.5);
      doc.fontSize(9).font('Helvetica-Bold').text('Chief Complaint: ', { continued: true });
      doc.font('Helvetica').text(rx.consultation.chiefComplaint);
      if (rx.consultation.diagnosis) {
        doc.font('Helvetica-Bold').text('Diagnosis: ', { continued: true });
        doc.font('Helvetica').text(rx.consultation.diagnosis);
      }
      if (rx.consultation.vitalsJson && typeof rx.consultation.vitalsJson === 'object') {
        const vitals = Object.entries(rx.consultation.vitalsJson as Record<string, unknown>)
          .filter(([, v]) => v !== '' && v !== null && v !== undefined)
          .map(([k, v]) => `${k}: ${v}`)
          .join('  |  ');
        if (vitals) {
          doc.font('Helvetica-Bold').text('Vitals: ', { continued: true });
          doc.font('Helvetica').text(vitals);
        }
      }
      doc.moveDown(0.8);

      const y0 = doc.y;
      doc.rect(40, y0, doc.page.width - 80, 20).fill('#EFF6FF');
      doc.fillColor('#0B1F3A').fontSize(9).font('Helvetica-Bold');
      doc.text('Medicine', 46, y0 + 6);
      doc.text('Dosage', 210, y0 + 6);
      doc.text('Frequency', 280, y0 + 6);
      doc.text('Duration', 360, y0 + 6);
      doc.text('Qty', 440, y0 + 6);
      doc.text('Instructions', 475, y0 + 6);
      doc.y = y0 + 26;

      doc.fillColor('#0F172A').font('Helvetica').fontSize(9);
      for (const item of rx.items) {
        const ry = doc.y;
        doc.font('Helvetica-Bold').text(item.medicineName, 46, ry, { width: 158 });
        doc.font('Helvetica').text(item.dosage, 210, ry, { width: 65 });
        doc.text(item.frequency, 280, ry, { width: 75 });
        doc.text(item.duration, 360, ry, { width: 75 });
        doc.text(String(item.quantity), 440, ry, { width: 30 });
        doc.text(item.instructions || '-', 475, ry, { width: 80 });
        doc.y = ry + 18;
      }

      doc.moveDown(1);
      if (rx.consultation.treatmentPlan) {
        doc.font('Helvetica-Bold').text('Treatment Plan / Advice:');
        doc.font('Helvetica').text(rx.consultation.treatmentPlan);
        doc.moveDown(0.5);
      }
      if (rx.notes) {
        doc.font('Helvetica-Bold').text('Prescription Notes:');
        doc.font('Helvetica').text(rx.notes);
        doc.moveDown(0.5);
      }
      if (rx.consultation.followUpDate) {
        doc.font('Helvetica-Bold')
          .text(`Follow-up Date: ${new Date(rx.consultation.followUpDate).toLocaleDateString()}`);
      }

      this.renderFooter(
        doc,
        `Generated by ${branding.name} — Clinical Prescription (Valid without digital signature for authorized hospital issue).`,
      );
      doc.end();
    });
  }

  async generateAdmissionPdf(admission: {
    admissionNumber: string;
    admittedAt: Date;
    admissionReason: string;
    patient: { patientCode: string; firstName: string; lastName: string; gender: string; ageYears: number | null; phone: string };
    attendingDoc: { staff: { firstName: string; lastName: string }; specialization: string };
    bedAllocations: Array<{ bed: { bedNumber: string; roomNumber: string | null; ward: { name: string; wardType: string } } }>;
  }): Promise<Buffer> {
    const branding = await this.getHospitalBranding();
    const alloc = admission.bedAllocations[0];
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      this.renderHeader(doc, branding, 'IPD ADMISSION RECORD');
      doc.fontSize(10).font('Helvetica-Bold').text(`Admission No: ${admission.admissionNumber}`);
      doc.font('Helvetica').text(`Admitted At: ${new Date(admission.admittedAt).toLocaleString()}`);
      doc.moveDown(0.6);
      doc.text(`Patient: ${admission.patient.firstName} ${admission.patient.lastName} (${admission.patient.patientCode})`);
      doc.text(`Age / Gender: ${admission.patient.ageYears ?? 'N/A'} yrs / ${admission.patient.gender}  |  Phone: ${admission.patient.phone}`);
      doc.text(`Attending Doctor: Dr. ${admission.attendingDoc.staff.firstName} ${admission.attendingDoc.staff.lastName} (${admission.attendingDoc.specialization})`);
      if (alloc) {
        doc.text(
          `Ward / Room / Bed: ${alloc.bed.ward.name} (${alloc.bed.ward.wardType})${alloc.bed.roomNumber ? ` / Room ${alloc.bed.roomNumber}` : ''} / Bed ${alloc.bed.bedNumber}`,
        );
      }
      doc.moveDown(0.8);
      doc.font('Helvetica-Bold').text('Admission Reason:');
      doc.font('Helvetica').text(admission.admissionReason);

      this.renderFooter(doc, `CloudHospital IPD Admission Document — ${branding.name}`);
      doc.end();
    });
  }
}
