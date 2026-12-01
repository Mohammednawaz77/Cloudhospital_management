import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { generateCode } from '../common/utils/code-generator';

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(date?: string, status?: string, search?: string) {
    const where: Prisma.AppointmentWhereInput = {};
    if (status) where.status = status;
    if (date) {
      const start = new Date(date);
      start.setHours(0, 0, 0, 0);
      const end = new Date(date);
      end.setHours(23, 59, 59, 999);
      where.scheduledAt = { gte: start, lte: end };
    }
    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { appointmentCode: { contains: q, mode: 'insensitive' } },
        { patient: { firstName: { contains: q, mode: 'insensitive' } } },
        { patient: { lastName: { contains: q, mode: 'insensitive' } } },
        { patient: { patientCode: { contains: q, mode: 'insensitive' } } },
      ];
    }

    return this.prisma.appointment.findMany({
      where,
      orderBy: { scheduledAt: 'asc' },
      take: 100,
      include: {
        patient: { select: { id: true, patientCode: true, firstName: true, lastName: true, phone: true } },
        doctor: { include: { staff: { select: { firstName: true, lastName: true } } } },
        department: { select: { id: true, name: true } },
      },
    });
  }

  async create(
    input: {
      patientId: string;
      doctorId: string;
      departmentId: string;
      scheduledAt: string;
      reason?: string;
      notes?: string;
    },
    actorId: string,
    ipAddress?: string,
  ) {
    const appt = await this.prisma.appointment.create({
      data: {
        appointmentCode: generateCode('APT'),
        patientId: input.patientId,
        doctorId: input.doctorId,
        departmentId: input.departmentId,
        scheduledAt: new Date(input.scheduledAt),
        status: 'SCHEDULED',
        reason: input.reason || null,
        notes: input.notes || null,
      },
      include: {
        patient: { select: { patientCode: true, firstName: true, lastName: true } },
        doctor: { include: { staff: { select: { firstName: true, lastName: true } } } },
        department: { select: { name: true } },
      },
    });

    await this.audit.log({
      userId: actorId,
      action: 'APPOINTMENT_CREATED',
      entityType: 'appointment',
      entityId: appt.id,
      ipAddress,
    });

    return appt;
  }

  async updateStatus(
    id: string,
    status: string,
    scheduledAt: string | undefined,
    actorId: string,
    ipAddress?: string,
  ) {
    const appt = await this.prisma.appointment.findUnique({ where: { id } });
    if (!appt) throw new NotFoundException('Appointment not found');

    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.appointment.update({
        where: { id },
        data: {
          status,
          scheduledAt: scheduledAt ? new Date(scheduledAt) : appt.scheduledAt,
          checkedInAt: status === 'CHECKED_IN' ? new Date() : appt.checkedInAt,
        },
      });

      if (status === 'CHECKED_IN') {
        const existingEnc = await tx.encounter.findFirst({ where: { appointmentId: id } });
        if (!existingEnc) {
          await tx.encounter.create({
            data: {
              encounterCode: generateCode('OPD'),
              patientId: appt.patientId,
              appointmentId: appt.id,
              type: 'OPD',
              status: 'OPEN',
            },
          });
        }
      }
      return res;
    });

    await this.audit.log({
      userId: actorId,
      action: `APPOINTMENT_${status}`,
      entityType: 'appointment',
      entityId: id,
      ipAddress,
    });

    return updated;
  }
}
