import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { generateCode } from '../common/utils/code-generator';

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listDepartments() {
    return this.prisma.department.findMany({
      where: { deletedAt: null, isActive: true },
      orderBy: { name: 'asc' },
    });
  }

  async listStaff() {
    return this.prisma.staff.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: {
        department: { select: { id: true, name: true } },
        user: { select: { id: true, username: true } },
        doctor: { select: { id: true, specialization: true, consultationFee: true } },
      },
    });
  }

  async createStaff(
    input: {
      firstName: string;
      lastName: string;
      jobTitle: string;
      departmentId?: string;
      phone: string;
      email?: string;
      employmentType?: string;
      userId?: string;
    },
    actorId: string,
    ipAddress?: string,
  ) {
    const staff = await this.prisma.staff.create({
      data: {
        employeeCode: generateCode('EMP'),
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        jobTitle: input.jobTitle.trim(),
        departmentId: input.departmentId || null,
        phone: input.phone.trim(),
        email: input.email || null,
        employmentType: input.employmentType || 'FULL_TIME',
        userId: input.userId || null,
      },
    });

    await this.audit.log({
      userId: actorId,
      action: 'STAFF_CREATED',
      entityType: 'staff',
      entityId: staff.id,
      ipAddress,
    });

    return staff;
  }

  async listDoctors() {
    return this.prisma.doctor.findMany({
      include: {
        staff: { select: { firstName: true, lastName: true, phone: true, email: true, status: true } },
        department: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async createDoctor(
    input: {
      staffId: string;
      departmentId: string;
      registrationNumber: string;
      specialization: string;
      qualification: string;
      consultationFee: number;
      scheduleJson?: Record<string, unknown>;
    },
    actorId: string,
    ipAddress?: string,
  ) {
    const existing = await this.prisma.doctor.findUnique({
      where: { registrationNumber: input.registrationNumber },
    });
    if (existing) {
      throw new ConflictException('Doctor registration number already exists');
    }

    const doc = await this.prisma.doctor.create({
      data: {
        staffId: input.staffId,
        departmentId: input.departmentId,
        registrationNumber: input.registrationNumber,
        specialization: input.specialization,
        qualification: input.qualification,
        consultationFee: input.consultationFee,
        scheduleJson: (input.scheduleJson as object) ?? { days: ['Mon-Sat'], hours: '09:00-17:00' },
      },
      include: {
        staff: true,
        department: true,
      },
    });

    await this.audit.log({
      userId: actorId,
      action: 'DOCTOR_CREATED',
      entityType: 'doctor',
      entityId: doc.id,
      ipAddress,
    });

    return doc;
  }
}
