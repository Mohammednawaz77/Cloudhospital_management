import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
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

  async createDepartment(
    input: { code: string; name: string; description?: string },
    actorId: string,
    ipAddress?: string,
  ) {
    const dept = await this.prisma.department.create({
      data: {
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
        description: input.description || null,
      },
    });
    await this.audit.log({
      userId: actorId,
      action: 'DEPARTMENT_CREATED',
      entityType: 'department',
      entityId: dept.id,
      ipAddress,
    });
    return dept;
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

  async deleteStaff(id: string, actorId: string, ipAddress?: string) {
    const staff = await this.prisma.staff.findFirst({ where: { id, deletedAt: null } });
    if (!staff) throw new NotFoundException('Staff member not found');
    await this.prisma.staff.update({
      where: { id },
      data: { deletedAt: new Date(), status: 'INACTIVE' },
    });
    void this.audit
      .log({ userId: actorId, action: 'STAFF_REMOVED', entityType: 'staff', entityId: id, ipAddress })
      .catch(() => undefined);
    return { success: true };
  }

  async deleteDoctor(id: string, actorId: string, ipAddress?: string) {
    const doc = await this.prisma.doctor.findUnique({ where: { id }, include: { staff: true } });
    if (!doc) throw new NotFoundException('Doctor not found');
    await this.prisma.staff.update({
      where: { id: doc.staffId },
      data: { deletedAt: new Date(), status: 'INACTIVE' },
    });
    void this.audit
      .log({ userId: actorId, action: 'DOCTOR_REMOVED', entityType: 'doctor', entityId: id, ipAddress })
      .catch(() => undefined);
    return { success: true };
  }

  async updateStaff(
    id: string,
    input: { firstName: string; lastName: string; jobTitle: string; departmentId?: string; phone: string; email?: string },
    actorId: string,
    ipAddress?: string,
  ) {
    const staff = await this.prisma.staff.findFirst({ where: { id, deletedAt: null } });
    if (!staff) throw new NotFoundException('Staff member not found');
    const updated = await this.prisma.staff.update({
      where: { id },
      data: {
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        jobTitle: input.jobTitle.trim(),
        departmentId: input.departmentId || null,
        phone: input.phone.trim(),
        email: input.email || null,
      },
    });
    void this.audit
      .log({ userId: actorId, action: 'STAFF_UPDATED', entityType: 'staff', entityId: id, ipAddress })
      .catch(() => undefined);
    return updated;
  }

  async updateDoctor(
    id: string,
    input: { departmentId: string; registrationNumber?: string; specialization: string; qualification: string; consultationFee: number },
    actorId: string,
    ipAddress?: string,
  ) {
    const doc = await this.prisma.doctor.findUnique({ where: { id } });
    if (!doc) throw new NotFoundException('Doctor not found');
    const regNo = input.registrationNumber?.trim() || null;
    if (regNo) {
      const existing = await this.prisma.doctor.findUnique({ where: { registrationNumber: regNo } });
      if (existing && existing.id !== id) {
        throw new ConflictException('Doctor registration number already exists');
      }
    }
    const updated = await this.prisma.doctor.update({
      where: { id },
      data: {
        departmentId: input.departmentId,
        registrationNumber: regNo,
        specialization: input.specialization,
        qualification: input.qualification,
        consultationFee: input.consultationFee,
      },
    });
    void this.audit
      .log({ userId: actorId, action: 'DOCTOR_UPDATED', entityType: 'doctor', entityId: id, ipAddress })
      .catch(() => undefined);
    return updated;
  }

  async listDoctors(departmentId?: string) {
    return this.prisma.doctor.findMany({
      where: {
        ...(departmentId ? { departmentId } : {}),
        staff: { status: 'ACTIVE', deletedAt: null },
      },
      include: {
        staff: { select: { firstName: true, lastName: true, phone: true, email: true, status: true } },
        department: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async listDoctorsLookup() {
    const doctors = await this.prisma.doctor.findMany({
      where: { staff: { status: 'ACTIVE', deletedAt: null } },
      select: {
        id: true,
        departmentId: true,
        specialization: true,
        qualification: true,
        consultationFee: true,
        isAvailable: true,
        staff: { select: { firstName: true, lastName: true } },
        department: { select: { id: true, name: true } },
      },
      orderBy: { staff: { firstName: 'asc' } },
    });
    return doctors.map((d) => ({
      id: d.id,
      departmentId: d.departmentId,
      displayName: `Dr. ${d.staff.firstName} ${d.staff.lastName}`,
      specialization: d.specialization,
      qualification: d.qualification,
      consultationFee: Number(d.consultationFee),
      isAvailable: d.isAvailable,
      staff: { firstName: d.staff.firstName, lastName: d.staff.lastName },
      department: { id: d.department.id, name: d.department.name },
    }));
  }

  async createDoctor(
    input: {
      staffId: string;
      departmentId: string;
      registrationNumber?: string;
      specialization: string;
      qualification: string;
      consultationFee: number;
      scheduleJson?: Record<string, unknown>;
    },
    actorId: string,
    ipAddress?: string,
  ) {
    const regNo = input.registrationNumber?.trim() || null;
    if (regNo) {
      const existing = await this.prisma.doctor.findUnique({
        where: { registrationNumber: regNo },
      });
      if (existing) {
        throw new ConflictException('Doctor registration number already exists');
      }
    }

    const doc = await this.prisma.doctor.create({
      data: {
        staffId: input.staffId,
        departmentId: input.departmentId,
        registrationNumber: regNo,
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

    void this.audit
      .log({ userId: actorId, action: 'DOCTOR_CREATED', entityType: 'doctor', entityId: doc.id, ipAddress })
      .catch(() => undefined);

    return doc;
  }
}
