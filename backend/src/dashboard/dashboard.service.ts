import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { istDateKey, istDayBoundsInclusive } from '../common/utils/hospital-date';

export interface DashboardKpi {
  key: string;
  label: string;
  value: string | number;
  tone: 'medical' | 'emerald' | 'indigo' | 'amber' | 'red' | 'slate';
  isCurrency?: boolean;
}

export interface DashboardQuickAction {
  label: string;
  to: string;
}

export interface DashboardListSection {
  title: string;
  emptyText: string;
  rows: Array<{
    id: string;
    primary: string;
    secondary: string;
    badge?: string;
    badgeTone?: 'medical' | 'emerald' | 'indigo' | 'amber' | 'red' | 'slate';
  }>;
}

export interface RoleDashboardPayload {
  date: string;
  roleCode: string;
  title: string;
  subtitle: string;
  kpis: DashboardKpi[];
  quickActions: DashboardQuickAction[];
  sections: DashboardListSection[];
}

const ROLE_PRIORITY = [
  'SUPER_ADMIN',
  'HOSPITAL_MANAGER',
  'DOCTOR',
  'RECEPTIONIST',
  'LAB_ADMIN',
  'LAB_TECHNICIAN',
  'PHARMACIST',
  'INVENTORY_MANAGER',
  'ACCOUNTANT',
  'WARD_NURSE',
];

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  private resolvePrimaryRole(roles: string[]): string {
    for (const r of ROLE_PRIORITY) {
      if (roles.includes(r)) return r;
    }
    return roles[0] || 'STAFF';
  }

  async getRoleDashboard(
    user: AuthenticatedUser,
    dateParam?: string,
  ): Promise<RoleDashboardPayload> {
    const targetDate = dateParam ? new Date(dateParam) : new Date();
    const { start: startOfDay, end: endOfDay } = istDayBoundsInclusive(targetDate);
    const dateStr = istDateKey(targetDate);

    const roleCode = this.resolvePrimaryRole(user.roles);

    switch (roleCode) {
      case 'SUPER_ADMIN':
      case 'HOSPITAL_MANAGER':
        return this.buildAdminDashboard(dateStr, startOfDay, endOfDay, roleCode);
      case 'RECEPTIONIST':
        return this.buildReceptionistDashboard(dateStr, startOfDay, endOfDay);
      case 'DOCTOR':
        return this.buildDoctorDashboard(dateStr, startOfDay, endOfDay, user.id);
      case 'LAB_TECHNICIAN':
        return this.buildLabTechDashboard(dateStr, startOfDay, endOfDay);
      case 'LAB_ADMIN':
        return this.buildLabAdminDashboard(dateStr, startOfDay, endOfDay);
      case 'PHARMACIST':
        return this.buildPharmacistDashboard(dateStr, startOfDay, endOfDay);
      case 'INVENTORY_MANAGER':
        return this.buildInventoryDashboard(dateStr);
      case 'ACCOUNTANT':
        return this.buildAccountantDashboard(dateStr, startOfDay, endOfDay);
      case 'WARD_NURSE':
        return this.buildWardNurseDashboard(dateStr);
      default:
        return this.buildAdminDashboard(dateStr, startOfDay, endOfDay, roleCode);
    }
  }

  private async buildAdminDashboard(
    date: string,
    startOfDay: Date,
    endOfDay: Date,
    roleCode: string,
  ): Promise<RoleDashboardPayload> {
    const [
      totalPatients,
      totalAppointments,
      openOpd,
      activeIpd,
      availableBeds,
      activeUsers,
      activeDoctors,
      dailyRevenueAgg,
      monthlyRevenueAgg,
      outstandingInvoices,
      recentAudits,
      departments,
    ] = await Promise.all([
      this.prisma.patient.count({ where: { deletedAt: null } }),
      this.prisma.appointment.count({
        where: { scheduledAt: { gte: startOfDay, lte: endOfDay } },
      }),
      this.prisma.encounter.count({ where: { type: 'OPD', status: 'OPEN' } }),
      this.prisma.admission.count({ where: { status: 'ADMITTED' } }),
      this.prisma.bed.count({ where: { status: 'AVAILABLE', isActive: true } }),
      this.prisma.user.count({ where: { isActive: true, deletedAt: null } }),
      this.prisma.doctor.count(),
      this.prisma.payment.aggregate({
        where: { paidAt: { gte: startOfDay, lte: endOfDay } },
        _sum: { amount: true },
      }),
      this.prisma.payment.aggregate({
        where: {
          paidAt: {
            gte: new Date(new Date().setDate(new Date().getDate() - 30)),
            lte: new Date(),
          },
        },
        _sum: { amount: true },
      }),
      this.prisma.invoice.count({ where: { status: { in: ['ISSUED', 'PARTIAL'] } } }),
      this.prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 6,
        include: { user: { select: { username: true } } },
      }),
      this.prisma.department.findMany({
        where: { isActive: true, deletedAt: null },
        include: { _count: { select: { doctors: true, staff: true } } },
      }),
    ]);

    return {
      date,
      roleCode,
      title: 'Hospital Administration Overview',
      subtitle: 'System governance, clinical capacity, and authorized financial metrics',
      kpis: [
        { key: 'totalPatients', label: 'Total Patients', value: totalPatients, tone: 'medical' },
        { key: 'todayAppointments', label: "Today's Appointments", value: totalAppointments, tone: 'indigo' },
        { key: 'openOpd', label: 'Active OPD Queue', value: openOpd, tone: 'amber' },
        { key: 'activeIpd', label: 'Active IPD Patients', value: activeIpd, tone: 'emerald' },
        { key: 'availableBeds', label: 'Available Beds', value: availableBeds, tone: 'emerald' },
        { key: 'activeUsers', label: 'Active Employee Accounts', value: activeUsers, tone: 'slate' },
        { key: 'activeDoctors', label: 'Registered Doctors', value: activeDoctors, tone: 'medical' },
        {
          key: 'dailyRevenue',
          label: 'Daily Collections',
          value: Number(dailyRevenueAgg._sum.amount ?? 0).toFixed(2),
          tone: 'emerald',
          isCurrency: true,
        },
        {
          key: 'monthlyRevenue',
          label: '30-Day Collections',
          value: Number(monthlyRevenueAgg._sum.amount ?? 0).toFixed(2),
          tone: 'indigo',
          isCurrency: true,
        },
        {
          key: 'outstandingInvoices',
          label: 'Outstanding Invoices',
          value: outstandingInvoices,
          tone: 'amber',
        },
      ],
      quickActions: [
        { label: 'User Accounts', to: '/users' },
        { label: 'Staff & Doctors', to: '/staff' },
        { label: 'Hospital Settings', to: '/settings' },
        { label: 'Audit Logs', to: '/audit-logs' },
        { label: 'Reports', to: '/reports' },
      ],
      sections: [
        {
          title: 'Recent Audit Activity',
          emptyText: 'No audit events recorded yet.',
          rows: recentAudits.map((a) => ({
            id: a.id,
            primary: `${a.action} (${a.entityType})`,
            secondary: `${a.user?.username ?? 'system'} • ${new Date(a.createdAt).toLocaleString()}`,
            badge: a.ipAddress || 'local',
            badgeTone: 'slate',
          })),
        },
        {
          title: 'Active Departments',
          emptyText: 'No active departments configured.',
          rows: departments.map((d) => ({
            id: d.id,
            primary: `${d.name} (${d.code})`,
            secondary: `${d._count.doctors} doctors • ${d._count.staff} staff`,
            badge: 'Active',
            badgeTone: 'emerald',
          })),
        },
      ],
    };
  }

  private async buildReceptionistDashboard(
    date: string,
    startOfDay: Date,
    endOfDay: Date,
  ): Promise<RoleDashboardPayload> {
    const [
      todayRegistrations,
      todayAppointments,
      checkedInQueue,
      pendingInvoices,
      todayCollectionsAgg,
      appointmentsList,
      opdQueue,
    ] = await Promise.all([
      this.prisma.patient.count({
        where: { deletedAt: null, createdAt: { gte: startOfDay, lte: endOfDay } },
      }),
      this.prisma.appointment.count({
        where: { scheduledAt: { gte: startOfDay, lte: endOfDay } },
      }),
      this.prisma.encounter.count({ where: { type: 'OPD', status: 'OPEN' } }),
      this.prisma.invoice.count({ where: { status: { in: ['ISSUED', 'PARTIAL'] } } }),
      this.prisma.payment.aggregate({
        where: { paidAt: { gte: startOfDay, lte: endOfDay } },
        _sum: { amount: true },
      }),
      this.prisma.appointment.findMany({
        where: { scheduledAt: { gte: startOfDay, lte: endOfDay } },
        orderBy: { scheduledAt: 'asc' },
        take: 6,
        include: {
          patient: { select: { patientCode: true, firstName: true, lastName: true } },
          doctor: { include: { staff: { select: { firstName: true, lastName: true } } } },
        },
      }),
      this.prisma.encounter.findMany({
        where: { type: 'OPD', status: 'OPEN' },
        orderBy: { startedAt: 'asc' },
        take: 6,
        include: {
          patient: { select: { patientCode: true, firstName: true, lastName: true } },
        },
      }),
    ]);

    return {
      date,
      roleCode: 'RECEPTIONIST',
      title: 'Front Desk & Reception Dashboard',
      subtitle: 'Patient registration, appointment scheduling, check-in queue, and receipts',
      kpis: [
        { key: 'todayReg', label: "Today's Registrations", value: todayRegistrations, tone: 'emerald' },
        { key: 'todayAppt', label: "Today's Appointments", value: todayAppointments, tone: 'indigo' },
        { key: 'opdQueue', label: 'Patients in OPD Queue', value: checkedInQueue, tone: 'amber' },
        {
          key: 'todayCollections',
          label: "Today's Collections",
          value: Number(todayCollectionsAgg._sum.amount ?? 0).toFixed(2),
          tone: 'emerald',
          isCurrency: true,
        },
        { key: 'pendingBills', label: 'Unpaid / Partial Invoices', value: pendingInvoices, tone: 'red' },
      ],
      quickActions: [
        { label: 'Register Patient', to: '/patients' },
        { label: 'Book Appointment', to: '/appointments' },
        { label: 'OPD Check-In Queue', to: '/reception' },
        { label: 'Collect Payment & Receipts', to: '/billing' },
      ],
      sections: [
        {
          title: "Today's Appointments",
          emptyText: 'No appointments scheduled for this date.',
          rows: appointmentsList.map((a) => ({
            id: a.id,
            primary: `${a.patient.firstName} ${a.patient.lastName} (${a.patient.patientCode})`,
            secondary: `Dr. ${a.doctor.staff.firstName} ${a.doctor.staff.lastName} • ${new Date(a.scheduledAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
            badge: a.status,
            badgeTone: a.status === 'CHECKED_IN' ? 'emerald' : 'indigo',
          })),
        },
        {
          title: 'Active OPD Waiting Queue',
          emptyText: 'No patients waiting in OPD queue.',
          rows: opdQueue.map((e) => ({
            id: e.id,
            primary: `${e.patient.firstName} ${e.patient.lastName} (${e.patient.patientCode})`,
            secondary: `${e.encounterCode} • Checked in ${new Date(e.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
            badge: e.status,
            badgeTone: 'amber',
          })),
        },
      ],
    };
  }

  private async buildDoctorDashboard(
    date: string,
    startOfDay: Date,
    endOfDay: Date,
    userId: string,
  ): Promise<RoleDashboardPayload> {
    const doctorProfile = await this.prisma.doctor.findFirst({
      where: { staff: { userId } },
      include: { staff: true, department: true },
    });

    if (!doctorProfile) {
      return {
        date,
        roleCode: 'DOCTOR',
        title: 'Doctor Clinical Dashboard',
        subtitle: 'Your account is not yet linked to a Doctor profile. Contact Super Admin.',
        kpis: [],
        quickActions: [{ label: 'OPD Consultations', to: '/opd' }],
        sections: [],
      };
    }

    const [
      myTodayAppts,
      myCompletedConsults,
      myAdmittedIpd,
      verifiedLabReports,
      apptRows,
      labRows,
    ] = await Promise.all([
      this.prisma.appointment.count({
        where: {
          doctorId: doctorProfile.id,
          scheduledAt: { gte: startOfDay, lte: endOfDay },
        },
      }),
      this.prisma.consultation.count({
        where: {
          doctorId: doctorProfile.id,
          consultationDate: { gte: startOfDay, lte: endOfDay },
        },
      }),
      this.prisma.admission.count({
        where: { attendingDocId: doctorProfile.id, status: 'ADMITTED' },
      }),
      this.prisma.labOrder.count({
        where: { orderedById: userId, status: 'COMPLETED' },
      }),
      this.prisma.appointment.findMany({
        where: {
          doctorId: doctorProfile.id,
          scheduledAt: { gte: startOfDay, lte: endOfDay },
        },
        orderBy: { scheduledAt: 'asc' },
        take: 6,
        include: {
          patient: { select: { patientCode: true, firstName: true, lastName: true } },
        },
      }),
      this.prisma.labOrder.findMany({
        where: { orderedById: userId },
        orderBy: { orderedAt: 'desc' },
        take: 6,
        include: {
          patient: { select: { patientCode: true, firstName: true, lastName: true } },
        },
      }),
    ]);

    return {
      date,
      roleCode: 'DOCTOR',
      title: `Dr. ${doctorProfile.staff.firstName} ${doctorProfile.staff.lastName} — Clinical Workspace`,
      subtitle: `${doctorProfile.specialization} • ${doctorProfile.department.name}`,
      kpis: [
        { key: 'myAppts', label: 'My Appointments Today', value: myTodayAppts, tone: 'indigo' },
        { key: 'myConsults', label: 'Consultations Completed', value: myCompletedConsults, tone: 'emerald' },
        { key: 'myIpd', label: 'My Admitted IPD Patients', value: myAdmittedIpd, tone: 'medical' },
        { key: 'myLabs', label: 'Verified Lab Reports', value: verifiedLabReports, tone: 'emerald' },
      ],
      quickActions: [
        { label: 'OPD Consultations & Rx', to: '/opd' },
        { label: 'My Appointments', to: '/appointments' },
        { label: 'IPD Rounds', to: '/ipd' },
        { label: 'Lab Reports', to: '/laboratory' },
      ],
      sections: [
        {
          title: 'My Assigned Appointments Today',
          emptyText: 'No appointments assigned to you for this date.',
          rows: apptRows.map((a) => ({
            id: a.id,
            primary: `${a.patient.firstName} ${a.patient.lastName} (${a.patient.patientCode})`,
            secondary: `${a.appointmentCode} • ${new Date(a.scheduledAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
            badge: a.status,
            badgeTone: a.status === 'CHECKED_IN' ? 'emerald' : 'indigo',
          })),
        },
        {
          title: 'My Ordered Laboratory Tests',
          emptyText: 'No recent lab orders.',
          rows: labRows.map((o) => ({
            id: o.id,
            primary: `${o.orderNumber} — ${o.patient.firstName} ${o.patient.lastName}`,
            secondary: new Date(o.orderedAt).toLocaleString(),
            badge: o.status,
            badgeTone: o.status === 'COMPLETED' ? 'emerald' : 'amber',
          })),
        },
      ],
    };
  }

  private async buildLabTechDashboard(
    date: string,
    startOfDay: Date,
    endOfDay: Date,
  ): Promise<RoleDashboardPayload> {
    const [pendingCollection, inProgress, draftResults, completedToday, pendingOrders] =
      await Promise.all([
        this.prisma.labOrder.count({ where: { status: 'ORDERED' } }),
        this.prisma.labOrder.count({
          where: { status: { in: ['SAMPLE_COLLECTED', 'IN_PROGRESS'] } },
        }),
        this.prisma.labResult.count({ where: { status: 'DRAFT' } }),
        this.prisma.labResult.count({
          where: { submittedAt: { gte: startOfDay, lte: endOfDay } },
        }),
        this.prisma.labOrder.findMany({
          where: { status: { in: ['ORDERED', 'SAMPLE_COLLECTED', 'IN_PROGRESS'] } },
          orderBy: { orderedAt: 'asc' },
          take: 8,
          include: {
            patient: { select: { patientCode: true, firstName: true, lastName: true } },
            items: { include: { labTest: { select: { name: true } } } },
          },
        }),
      ]);

    return {
      date,
      roleCode: 'LAB_TECHNICIAN',
      title: 'Laboratory Technician Workbench',
      subtitle: 'Sample collection, processing, and result entry',
      kpis: [
        { key: 'pendingCollection', label: 'Awaiting Sample Collection', value: pendingCollection, tone: 'amber' },
        { key: 'inProgress', label: 'Samples in Processing', value: inProgress, tone: 'indigo' },
        { key: 'draftResults', label: 'Draft / Returned Results', value: draftResults, tone: 'red' },
        { key: 'submittedToday', label: 'Submitted Today', value: completedToday, tone: 'emerald' },
      ],
      quickActions: [
        { label: 'Lab Orders & Sample Collection', to: '/laboratory' },
      ],
      sections: [
        {
          title: 'Active Lab Orders',
          emptyText: 'No pending laboratory orders.',
          rows: pendingOrders.map((o) => ({
            id: o.id,
            primary: `${o.orderNumber} — ${o.patient.firstName} ${o.patient.lastName} (${o.patient.patientCode})`,
            secondary: o.items.map((i) => i.labTest.name).join(', '),
            badge: o.status,
            badgeTone: o.status === 'ORDERED' ? 'amber' : 'indigo',
          })),
        },
      ],
    };
  }

  private async buildLabAdminDashboard(
    date: string,
    startOfDay: Date,
    endOfDay: Date,
  ): Promise<RoleDashboardPayload> {
    const [pendingVerify, verifiedToday, activeTests, submittedRows, todayLabRevenueAgg] =
      await Promise.all([
        this.prisma.labResult.count({ where: { status: 'SUBMITTED' } }),
        this.prisma.labVerification.count({
          where: { verifiedAt: { gte: startOfDay, lte: endOfDay }, decision: 'APPROVED' },
        }),
        this.prisma.labTest.count({ where: { isActive: true } }),
        this.prisma.labResult.findMany({
          where: { status: 'SUBMITTED' },
          orderBy: { submittedAt: 'asc' },
          take: 8,
          include: {
            labOrderItem: {
              include: {
                labTest: { select: { name: true, code: true } },
                labOrder: {
                  include: {
                    patient: { select: { patientCode: true, firstName: true, lastName: true } },
                  },
                },
              },
            },
          },
        }),
        this.prisma.payment.aggregate({
          where: {
            paidAt: { gte: startOfDay, lte: endOfDay },
            invoice: { invoiceType: 'LAB' },
          },
          _sum: { amount: true },
        }),
      ]);

    return {
      date,
      roleCode: 'LAB_ADMIN',
      title: 'Laboratory Admin & Verification Dashboard',
      subtitle: 'Result review, verification sign-off, test catalog, and PDF reports',
      kpis: [
        { key: 'pendingVerify', label: 'Pending Verification', value: pendingVerify, tone: 'amber' },
        { key: 'verifiedToday', label: 'Verified Today', value: verifiedToday, tone: 'emerald' },
        { key: 'activeTests', label: 'Active Lab Tests', value: activeTests, tone: 'medical' },
        {
          key: 'todayLabRevenue',
          label: "Today's Lab Revenue",
          value: Number((todayLabRevenueAgg._sum as { amount: number | null } | null)?.amount ?? 0).toFixed(2),
          tone: 'emerald',
          isCurrency: true,
        },
      ],
      quickActions: [
        { label: 'Review & Verify Results', to: '/laboratory' },
        { label: 'Lab Reports', to: '/reports' },
      ],
      sections: [
        {
          title: 'Results Awaiting Verification',
          emptyText: 'No submitted results awaiting verification.',
          rows: submittedRows.map((r) => ({
            id: r.id,
            primary: `${r.labOrderItem.labTest.name} (${r.labOrderItem.labTest.code})`,
            secondary: `${r.labOrderItem.labOrder.orderNumber} • ${r.labOrderItem.labOrder.patient.firstName} ${r.labOrderItem.labOrder.patient.lastName}`,
            badge: 'SUBMITTED',
            badgeTone: 'amber',
          })),
        },
      ],
    };
  }

  private async buildPharmacistDashboard(
    date: string,
    startOfDay: Date,
    endOfDay: Date,
  ): Promise<RoleDashboardPayload> {
    const thirtyDays = new Date();
    thirtyDays.setDate(thirtyDays.getDate() + 30);

    const [activeRxCount, salesAgg, expiringBatches, activePrescriptions] = await Promise.all([
      this.prisma.prescription.count({ where: { status: 'ACTIVE' } }),
      this.prisma.pharmacySale.aggregate({
        where: { soldAt: { gte: startOfDay, lte: endOfDay } },
        _sum: { totalAmount: true },
        _count: { id: true },
      }),
      this.prisma.medicineBatch.count({
        where: { quantityOnHand: { gt: 0 }, expiryDate: { lte: thirtyDays } },
      }),
      this.prisma.prescription.findMany({
        where: { status: 'ACTIVE' },
        orderBy: { createdAt: 'desc' },
        take: 8,
        include: {
          patient: { select: { patientCode: true, firstName: true, lastName: true } },
          items: true,
        },
      }),
    ]);

    return {
      date,
      roleCode: 'PHARMACIST',
      title: 'Pharmacy & Dispensing Dashboard',
      subtitle: 'Authorized prescriptions, FEFO stock dispensing, and pharmacy billing',
      kpis: [
        { key: 'activeRx', label: 'Active Prescriptions', value: activeRxCount, tone: 'indigo' },
        { key: 'salesCount', label: "Today's Dispensing Sales", value: salesAgg._count.id, tone: 'emerald' },
        {
          key: 'salesTotal',
          label: "Today's Pharmacy Revenue",
          value: Number(salesAgg._sum.totalAmount ?? 0).toFixed(2),
          tone: 'medical',
          isCurrency: true,
        },
        { key: 'expiring', label: 'Expiring Batches (30d)', value: expiringBatches, tone: 'red' },
      ],
      quickActions: [
        { label: 'Dispense & Pharmacy POS', to: '/pharmacy' },
        { label: 'View Stock Batches', to: '/inventory' },
      ],
      sections: [
        {
          title: 'Recent Active Prescriptions',
          emptyText: 'No active prescriptions pending.',
          rows: activePrescriptions.map((rx) => ({
            id: rx.id,
            primary: `${rx.patient.firstName} ${rx.patient.lastName} (${rx.patient.patientCode})`,
            secondary: `${rx.items.length} medicine(s) • ${new Date(rx.createdAt).toLocaleString()}`,
            badge: rx.status,
            badgeTone: 'indigo',
          })),
        },
      ],
    };
  }

  private async buildInventoryDashboard(date: string): Promise<RoleDashboardPayload> {
    const thirtyDays = new Date();
    thirtyDays.setDate(thirtyDays.getDate() + 30);

    const [medicines, expiringList, openPos, recentMovements] = await Promise.all([
      this.prisma.medicine.findMany({
        where: { deletedAt: null, isActive: true },
        select: {
          id: true,
          brandName: true,
          reorderLevel: true,
          batches: { select: { quantityOnHand: true } },
        },
      }),
      this.prisma.medicineBatch.findMany({
        where: { quantityOnHand: { gt: 0 }, expiryDate: { lte: thirtyDays } },
        orderBy: { expiryDate: 'asc' },
        take: 6,
        include: { medicine: { select: { brandName: true, code: true } } },
      }),
      this.prisma.purchaseOrder.count({ where: { status: { in: ['DRAFT', 'ORDERED'] } } }),
      this.prisma.stockMovement.findMany({
        orderBy: { createdAt: 'desc' },
        take: 6,
        include: { medicine: { select: { brandName: true } } },
      }),
    ]);

    const lowStock = medicines.filter(
      (m) => m.batches.reduce((s, b) => s + b.quantityOnHand, 0) <= m.reorderLevel,
    );

    return {
      date,
      roleCode: 'INVENTORY_MANAGER',
      title: 'Inventory & Supply Chain Dashboard',
      subtitle: 'Batch tracking, expiry alerts, purchase orders, and stock ledger',
      kpis: [
        { key: 'totalItems', label: 'Active Catalog Items', value: medicines.length, tone: 'medical' },
        { key: 'lowStock', label: 'Low-Stock Alerts', value: lowStock.length, tone: 'amber' },
        { key: 'expiring', label: 'Expiring Batches (30d)', value: expiringList.length, tone: 'red' },
        { key: 'openPos', label: 'Open Purchase Orders', value: openPos, tone: 'indigo' },
      ],
      quickActions: [
        { label: 'Stock Batches & Receiving', to: '/inventory' },
        { label: 'Suppliers & POs', to: '/suppliers' },
        { label: 'Inventory Reports', to: '/reports' },
      ],
      sections: [
        {
          title: 'Expiring Batches (Next 30 Days)',
          emptyText: 'No batches expiring within 30 days.',
          rows: expiringList.map((b) => ({
            id: b.id,
            primary: `${b.medicine.brandName} (${b.batchNumber})`,
            secondary: `Qty: ${b.quantityOnHand} • Expires ${new Date(b.expiryDate).toLocaleDateString()}`,
            badge: 'Expiring',
            badgeTone: 'red',
          })),
        },
        {
          title: 'Recent Stock Movements',
          emptyText: 'No recent stock movements.',
          rows: recentMovements.map((m) => ({
            id: m.id,
            primary: `${m.medicine.brandName} (${m.movementType})`,
            secondary: `Delta: ${m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta} • Balance: ${m.balanceAfter}`,
            badge: m.referenceType,
            badgeTone: 'slate',
          })),
        },
      ],
    };
  }

  private async buildAccountantDashboard(
    date: string,
    startOfDay: Date,
    endOfDay: Date,
  ): Promise<RoleDashboardPayload> {
    const [paymentsAgg, refundsAgg, openInvoicesCount, recentPayments, unpaidInvoices] =
      await Promise.all([
        this.prisma.payment.aggregate({
          where: { paidAt: { gte: startOfDay, lte: endOfDay } },
          _sum: { amount: true },
          _count: { id: true },
        }),
        this.prisma.refund.aggregate({
          where: { refundedAt: { gte: startOfDay, lte: endOfDay } },
          _sum: { amount: true },
        }),
        this.prisma.invoice.count({ where: { status: { in: ['ISSUED', 'PARTIAL'] } } }),
        this.prisma.payment.findMany({
          orderBy: { paidAt: 'desc' },
          take: 6,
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
        this.prisma.invoice.findMany({
          where: { status: { in: ['ISSUED', 'PARTIAL'] } },
          orderBy: { issuedAt: 'desc' },
          take: 6,
          include: {
            patient: { select: { firstName: true, lastName: true, patientCode: true } },
          },
        }),
      ]);

    return {
      date,
      roleCode: 'ACCOUNTANT',
      title: 'Billing & Accounts Dashboard',
      subtitle: 'Collections, outstanding balances, refunds, expenses, and financial reports',
      kpis: [
        {
          key: 'collections',
          label: "Today's Collections",
          value: Number(paymentsAgg._sum.amount ?? 0).toFixed(2),
          tone: 'emerald',
          isCurrency: true,
        },
        { key: 'paymentCount', label: 'Payments Recorded Today', value: paymentsAgg._count.id, tone: 'medical' },
        { key: 'openInvoices', label: 'Outstanding Invoices', value: openInvoicesCount, tone: 'amber' },
        {
          key: 'refunds',
          label: "Today's Refunds",
          value: Number(refundsAgg._sum.amount ?? 0).toFixed(2),
          tone: 'red',
          isCurrency: true,
        },
      ],
      quickActions: [
        { label: 'Invoices & Payments', to: '/billing' },
        { label: 'Expenses & Accounts', to: '/accounts' },
        { label: 'Financial Reports', to: '/reports' },
      ],
      sections: [
        {
          title: 'Recent Payments',
          emptyText: 'No payments recorded.',
          rows: recentPayments.map((p) => ({
            id: p.id,
            primary: `${p.receiptNumber} — ${p.invoice.patient.firstName} ${p.invoice.patient.lastName}`,
            secondary: `${p.invoice.invoiceNumber} • ${p.paymentMethod.name}`,
            badge: Number(p.amount).toFixed(2),
            badgeTone: 'emerald',
          })),
        },
        {
          title: 'Outstanding Invoices',
          emptyText: 'No outstanding invoices.',
          rows: unpaidInvoices.map((inv) => ({
            id: inv.id,
            primary: `${inv.invoiceNumber} — ${inv.patient.firstName} ${inv.patient.lastName}`,
            secondary: `Total: ${Number(inv.totalAmount).toFixed(2)} • Paid: ${Number(inv.paidAmount).toFixed(2)}`,
            badge: inv.status,
            badgeTone: 'amber',
          })),
        },
      ],
    };
  }

  private async buildWardNurseDashboard(date: string): Promise<RoleDashboardPayload> {
    const [admittedCount, occupiedBeds, availableBeds, activeAdmissions, wards] =
      await Promise.all([
        this.prisma.admission.count({ where: { status: 'ADMITTED' } }),
        this.prisma.bed.count({ where: { status: 'OCCUPIED', isActive: true } }),
        this.prisma.bed.count({ where: { status: 'AVAILABLE', isActive: true } }),
        this.prisma.admission.findMany({
          where: { status: 'ADMITTED' },
          orderBy: { admittedAt: 'desc' },
          take: 6,
          include: {
            patient: { select: { patientCode: true, firstName: true, lastName: true } },
            bedAllocations: {
              where: { isCurrent: true },
              include: { bed: { include: { ward: true } } },
            },
          },
        }),
        this.prisma.ward.findMany({
          where: { isActive: true },
          include: { beds: { where: { isActive: true }, select: { status: true } } },
        }),
      ]);

    return {
      date,
      roleCode: 'WARD_NURSE',
      title: 'Ward & Nursing Care Dashboard',
      subtitle: 'Admitted patients, bed occupancy, vitals, and nursing care records',
      kpis: [
        { key: 'admitted', label: 'Active IPD Patients', value: admittedCount, tone: 'medical' },
        { key: 'occupied', label: 'Occupied Beds', value: occupiedBeds, tone: 'indigo' },
        { key: 'available', label: 'Available Beds', value: availableBeds, tone: 'emerald' },
        { key: 'wards', label: 'Active Wards', value: wards.length, tone: 'slate' },
      ],
      quickActions: [
        { label: 'Wards, Beds & Nursing Notes', to: '/ipd' },
        { label: 'Patient Directory', to: '/patients' },
      ],
      sections: [
        {
          title: 'Currently Admitted Patients',
          emptyText: 'No active IPD admissions.',
          rows: activeAdmissions.map((adm) => {
            const alloc = adm.bedAllocations[0];
            const bedLabel = alloc
              ? `${alloc.bed.ward.name} / Bed ${alloc.bed.bedNumber}`
              : 'Unassigned';
            return {
              id: adm.id,
              primary: `${adm.admissionNumber} — ${adm.patient.firstName} ${adm.patient.lastName}`,
              secondary: `${bedLabel} • Admitted ${new Date(adm.admittedAt).toLocaleDateString()}`,
              badge: adm.status,
              badgeTone: 'medical',
            };
          }),
        },
        {
          title: 'Ward Occupancy Summary',
          emptyText: 'No wards configured.',
          rows: wards.map((w) => {
            const occ = w.beds.filter((b) => b.status === 'OCCUPIED').length;
            return {
              id: w.id,
              primary: `${w.name} (${w.wardType})`,
              secondary: `${occ} / ${w.beds.length} beds occupied`,
              badge: `${w.beds.length - occ} free`,
              badgeTone: w.beds.length - occ > 0 ? 'emerald' : 'red',
            };
          }),
        },
      ],
    };
  }
}
