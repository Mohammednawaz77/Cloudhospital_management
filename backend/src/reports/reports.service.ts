import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PdfService } from '../common/pdf/pdf.service';
import { istDayBoundsInclusive } from '../common/utils/hospital-date';

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pdf: PdfService,
  ) {}

  async generateReportData(type: string, from?: string, to?: string): Promise<{
    title: string;
    columns: string[];
    rows: string[][];
  }> {
    const start = from
      ? istDayBoundsInclusive(from).start
      : istDayBoundsInclusive(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)).start;
    const end = to ? istDayBoundsInclusive(to).end : istDayBoundsInclusive(new Date()).end;

    switch (type) {
      case 'patient-registrations': {
        const rows = await this.prisma.patient.findMany({
          where: { deletedAt: null, createdAt: { gte: start, lte: end } },
          orderBy: { createdAt: 'desc' },
        });
        return {
          title: 'Patient Registrations Report',
          columns: ['Patient ID', 'Name', 'Gender', 'Phone', 'City', 'Registered At'],
          rows: rows.map((r) => [
            r.patientCode,
            `${r.firstName} ${r.lastName}`,
            r.gender,
            r.phone,
            r.city || '-',
            new Date(r.createdAt).toLocaleDateString(),
          ]),
        };
      }
      case 'opd-visits': {
        const rows = await this.prisma.consultation.findMany({
          where: { consultationDate: { gte: start, lte: end } },
          orderBy: { consultationDate: 'desc' },
          include: {
            patient: true,
            doctor: { include: { staff: true } },
          },
        });
        return {
          title: 'OPD Consultations Report',
          columns: ['Date', 'Patient ID', 'Patient', 'Doctor', 'Complaint', 'Diagnosis'],
          rows: rows.map((r) => [
            new Date(r.consultationDate).toLocaleDateString(),
            r.patient.patientCode,
            `${r.patient.firstName} ${r.patient.lastName}`,
            `Dr. ${r.doctor.staff.firstName} ${r.doctor.staff.lastName}`,
            r.chiefComplaint.slice(0, 40),
            (r.diagnosis || '-').slice(0, 40),
          ]),
        };
      }
      case 'ipd-admissions': {
        const rows = await this.prisma.admission.findMany({
          where: { admittedAt: { gte: start, lte: end } },
          orderBy: { admittedAt: 'desc' },
          include: { patient: true, attendingDoc: { include: { staff: true } } },
        });
        return {
          title: 'IPD Admissions Report',
          columns: ['Admission No', 'Patient', 'Doctor', 'Status', 'Admitted', 'Discharged'],
          rows: rows.map((r) => [
            r.admissionNumber,
            `${r.patient.firstName} ${r.patient.lastName}`,
            `Dr. ${r.attendingDoc.staff.firstName} ${r.attendingDoc.staff.lastName}`,
            r.status,
            new Date(r.admittedAt).toLocaleDateString(),
            r.dischargedAt ? new Date(r.dischargedAt).toLocaleDateString() : 'Active',
          ]),
        };
      }
      case 'lab-orders': {
        const rows = await this.prisma.labOrder.findMany({
          where: { orderedAt: { gte: start, lte: end } },
          orderBy: { orderedAt: 'desc' },
          include: { patient: true, items: { include: { labTest: true } } },
        });
        return {
          title: 'Laboratory Orders & Revenue Report',
          columns: ['Order No', 'Patient', 'Tests', 'Status', 'Total', 'Date'],
          rows: rows.map((r) => [
            r.orderNumber,
            `${r.patient.firstName} ${r.patient.lastName}`,
            r.items.map((i) => i.labTest.code).join(', '),
            r.status,
            r.items.reduce((s, i) => s + Number(i.price), 0).toFixed(2),
            new Date(r.orderedAt).toLocaleDateString(),
          ]),
        };
      }
      case 'pharmacy-sales': {
        const rows = await this.prisma.pharmacySale.findMany({
          where: { soldAt: { gte: start, lte: end } },
          orderBy: { soldAt: 'desc' },
          include: { patient: true },
        });
        return {
          title: 'Pharmacy Sales Report',
          columns: ['Sale No', 'Customer/Patient', 'Subtotal', 'Tax', 'Discount', 'Total', 'Date'],
          rows: rows.map((r) => [
            r.saleNumber,
            r.patient ? `${r.patient.firstName} ${r.patient.lastName}` : (r.customerName || 'Walk-in'),
            r.subtotal.toString(),
            r.taxAmount.toString(),
            r.discount.toString(),
            r.totalAmount.toString(),
            new Date(r.soldAt).toLocaleDateString(),
          ]),
        };
      }
      case 'stock-movements': {
        const rows = await this.prisma.stockMovement.findMany({
          where: { createdAt: { gte: start, lte: end } },
          orderBy: { createdAt: 'desc' },
          include: { medicine: true, batch: true },
        });
        return {
          title: 'Stock Ledger Movements Report',
          columns: ['Date', 'Medicine', 'Batch', 'Type', 'Delta', 'Balance After', 'Notes'],
          rows: rows.map((r) => [
            new Date(r.createdAt).toLocaleDateString(),
            r.medicine.brandName,
            r.batch.batchNumber,
            r.movementType,
            String(r.quantityDelta),
            String(r.balanceAfter),
            (r.notes || '-').slice(0, 35),
          ]),
        };
      }
      case 'daily-collections': {
        const rows = await this.prisma.payment.findMany({
          where: { paidAt: { gte: start, lte: end } },
          orderBy: { paidAt: 'desc' },
          include: { paymentMethod: true, invoice: { include: { patient: true } } },
        });
        return {
          title: 'Daily Collections Report',
          columns: ['Receipt No', 'Invoice No', 'Patient', 'Method', 'Amount', 'Date'],
          rows: rows.map((r) => [
            r.receiptNumber,
            r.invoice.invoiceNumber,
            `${r.invoice.patient.firstName} ${r.invoice.patient.lastName}`,
            r.paymentMethod.name,
            r.amount.toString(),
            new Date(r.paidAt).toLocaleDateString(),
          ]),
        };
      }
      case 'outstanding-payments': {
        const rows = await this.prisma.invoice.findMany({
          where: { status: { in: ['ISSUED', 'PARTIAL'] } },
          orderBy: { issuedAt: 'desc' },
          include: { patient: true },
        });
        return {
          title: 'Outstanding Payments Report',
          columns: ['Invoice No', 'Type', 'Patient', 'Total', 'Paid', 'Balance', 'Status'],
          rows: rows.map((r) => [
            r.invoiceNumber,
            r.invoiceType,
            `${r.patient.firstName} ${r.patient.lastName}`,
            r.totalAmount.toString(),
            r.paidAmount.toString(),
            (Number(r.totalAmount) - Number(r.paidAmount)).toFixed(2),
            r.status,
          ]),
        };
      }
      default:
        throw new BadRequestException(`Unsupported report type: ${type}`);
    }
  }

  toCsv(columns: string[], rows: string[][]): string {
    const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    return [columns.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  }

  async exportPdf(type: string, from?: string, to?: string) {
    const data = await this.generateReportData(type, from, to);
    const buffer = await this.pdf.generateReportPdf(data.title, data.columns, data.rows);
    return { buffer, filename: `${type}_report.pdf` };
  }
}
