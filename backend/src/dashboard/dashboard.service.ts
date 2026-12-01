import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(dateParam?: string) {
    const targetDate = dateParam ? new Date(dateParam) : new Date();
    const startOfDay = new Date(targetDate);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(targetDate);
    endOfDay.setHours(23, 59, 59, 999);

    const thirtyDaysFromNow = new Date();
    thirtyDaysFromNow.setDate(thirtyDaysFromNow.getDate() + 30);

    const [
      totalPatients,
      todayRegistrations,
      todayAppointments,
      activeIpdPatients,
      availableBeds,
      pendingLabOrders,
      completedLabReports,
      pharmacySalesAgg,
      dailyRevenueAgg,
      expiringBatchesCount,
      medicinesWithBatches,
      recentPatients,
      recentPayments,
    ] = await Promise.all([
      this.prisma.patient.count({ where: { deletedAt: null } }),
      this.prisma.patient.count({
        where: { deletedAt: null, createdAt: { gte: startOfDay, lte: endOfDay } },
      }),
      this.prisma.appointment.count({
        where: { scheduledAt: { gte: startOfDay, lte: endOfDay } },
      }),
      this.prisma.admission.count({ where: { status: 'ADMITTED' } }),
      this.prisma.bed.count({ where: { status: 'AVAILABLE', isActive: true } }),
      this.prisma.labOrder.count({
        where: { status: { in: ['ORDERED', 'SAMPLE_COLLECTED', 'IN_PROGRESS'] } },
      }),
      this.prisma.labResult.count({ where: { status: 'VERIFIED' } }),
      this.prisma.pharmacySale.aggregate({
        where: { soldAt: { gte: startOfDay, lte: endOfDay } },
        _sum: { totalAmount: true },
        _count: { id: true },
      }),
      this.prisma.payment.aggregate({
        where: { paidAt: { gte: startOfDay, lte: endOfDay } },
        _sum: { amount: true },
      }),
      this.prisma.medicineBatch.count({
        where: {
          quantityOnHand: { gt: 0 },
          expiryDate: { lte: thirtyDaysFromNow },
        },
      }),
      this.prisma.medicine.findMany({
        where: { deletedAt: null, isActive: true },
        select: {
          id: true,
          reorderLevel: true,
          batches: { select: { quantityOnHand: true } },
        },
      }),
      this.prisma.patient.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          patientCode: true,
          firstName: true,
          lastName: true,
          gender: true,
          phone: true,
          createdAt: true,
        },
      }),
      this.prisma.payment.findMany({
        orderBy: { paidAt: 'desc' },
        take: 5,
        include: {
          paymentMethod: { select: { name: true } },
          invoice: {
            select: {
              invoiceNumber: true,
              patient: { select: { firstName: true, lastName: true, patientCode: true } },
            },
          },
        },
      }),
    ]);

    const lowStockMedicines = medicinesWithBatches.filter((med) => {
      const totalStock = med.batches.reduce((sum, b) => sum + b.quantityOnHand, 0);
      return totalStock <= med.reorderLevel;
    }).length;

    return {
      date: startOfDay.toISOString().slice(0, 10),
      metrics: {
        totalPatients,
        todayRegistrations,
        todayAppointments,
        activeIpdPatients,
        availableBeds,
        pendingLabOrders,
        completedLabReports,
        pharmacySalesTotal: pharmacySalesAgg._sum.totalAmount?.toString() ?? '0.00',
        pharmacySalesCount: pharmacySalesAgg._count.id ?? 0,
        lowStockMedicines,
        expiringMedicines: expiringBatchesCount,
        dailyRevenue: dailyRevenueAgg._sum.amount?.toString() ?? '0.00',
      },
      recentPatients,
      recentPayments: recentPayments.map((p) => ({
        id: p.id,
        receiptNumber: p.receiptNumber,
        amount: p.amount.toString(),
        paymentMethod: p.paymentMethod.name,
        invoiceNumber: p.invoice.invoiceNumber,
        patientName: `${p.invoice.patient.firstName} ${p.invoice.patient.lastName}`,
        patientCode: p.invoice.patient.patientCode,
        paidAt: p.paidAt,
      })),
    };
  }
}
