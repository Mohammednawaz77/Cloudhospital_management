import { Injectable } from '@nestjs/common';
import * as PDFDocument from 'pdfkit';
import { PrismaService } from '../../prisma/prisma.service';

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
        parameters: Array<{ value: string; unit: string | null; referenceRange: string | null; abnormalFlag: string | null; labTestParameter: { name: string } }>;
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

        // Table header
        doc.fillColor('#334155').fontSize(9).font('Helvetica-Bold');
        const y0 = doc.y;
        doc.text('Parameter', 46, y0);
        doc.text('Result', 220, y0);
        doc.text('Unit', 310, y0);
        doc.text('Reference Range', 370, y0);
        doc.text('Flag', 490, y0);
        doc.moveTo(40, y0 + 14).lineTo(doc.page.width - 40, y0 + 14).strokeColor('#CBD5E1').stroke();
        doc.y = y0 + 18;

        doc.font('Helvetica').fontSize(9);
        for (const p of latestResult.parameters) {
          const rowY = doc.y;
          doc.fillColor('#0F172A').text(p.labTestParameter.name, 46, rowY, { width: 170 });
          doc.font('Helvetica-Bold').text(p.value, 220, rowY, { width: 85 });
          doc.font('Helvetica').text(p.unit || '-', 310, rowY, { width: 55 });
          doc.text(p.referenceRange || '-', 370, rowY, { width: 115 });
          doc.fillColor(p.abnormalFlag && p.abnormalFlag !== 'NORMAL' ? '#DC2626' : '#059669')
            .text(p.abnormalFlag || 'NORMAL', 490, rowY);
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
    status: string;
    patient: { patientCode: string; firstName: string; lastName: string; phone: string };
    items: Array<{ description: string; quantity: number; unitPrice: { toString(): string }; lineTotal: { toString(): string } }>;
  }): Promise<Buffer> {
    const branding = await this.getHospitalBranding();
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      this.renderHeader(doc, branding, `${invoice.invoiceType} INVOICE`);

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

      this.renderFooter(doc, `Thank you for choosing ${branding.name}. Computer-generated invoice.`);
      doc.end();
    });
  }

  async generateReceiptPdf(payment: {
    receiptNumber: string;
    amount: { toString(): string };
    paidAt: Date;
    referenceNo: string | null;
    paymentMethod: { name: string };
    invoice: {
      invoiceNumber: string;
      totalAmount: { toString(): string };
      paidAmount: { toString(): string };
      patient: { patientCode: string; firstName: string; lastName: string; phone: string };
    };
  }): Promise<Buffer> {
    const branding = await this.getHospitalBranding();
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      this.renderHeader(doc, branding, 'PAYMENT RECEIPT');
      doc.fontSize(11).font('Helvetica-Bold').text(`Receipt No: ${payment.receiptNumber}`);
      doc.font('Helvetica').fontSize(10).text(`Payment Date: ${new Date(payment.paidAt).toLocaleString()}`);
      doc.text(`Invoice Reference: ${payment.invoice.invoiceNumber}`);
      doc.moveDown(0.8);
      doc.text(`Received From: ${payment.invoice.patient.firstName} ${payment.invoice.patient.lastName} (${payment.invoice.patient.patientCode})`);
      doc.text(`Payment Method: ${payment.paymentMethod.name}${payment.referenceNo ? ` (Ref: ${payment.referenceNo})` : ''}`);
      doc.moveDown(1);
      doc.fontSize(14).font('Helvetica-Bold').fillColor('#059669')
        .text(`Amount Received: ${branding.currency}${payment.amount.toString()}`);
      doc.fillColor('#0F172A').font('Helvetica').fontSize(10).moveDown(0.5)
        .text(`Invoice Total: ${branding.currency}${payment.invoice.totalAmount.toString()} | Total Paid: ${branding.currency}${payment.invoice.paidAmount.toString()}`);

      this.renderFooter(doc, `Official Payment Receipt — ${branding.name}`);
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
}
