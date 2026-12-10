import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { nextCode } from '../common/utils/code-generator';
import { assertDoctorRecordAccess } from '../common/utils/doctor-access';

@Injectable()
export class PatientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private isDoctorOnly(actor?: AuthenticatedUser): boolean {
    if (!actor) return false;
    return (
      actor.roles.includes('DOCTOR') &&
      !actor.roles.includes('SUPER_ADMIN') &&
      !actor.roles.includes('HOSPITAL_MANAGER') &&
      !actor.roles.includes('RECEPTIONIST')
    );
  }

  private async getDoctorIdForUser(userId: string): Promise<string | null> {
    const doc = await this.prisma.doctor.findFirst({
      where: { staff: { userId } },
      select: { id: true },
    });
    return doc?.id ?? null;
  }

  private async nextPatientCode(): Promise<string> {
    return nextCode(this.prisma, 'PAT');
  }

  async list(search?: string, gender?: string, actor?: AuthenticatedUser, limit?: number) {
    const where: Prisma.PatientWhereInput = { deletedAt: null };
    if (gender) where.gender = gender;

    if (this.isDoctorOnly(actor) && actor) {
      const doctorId = await this.getDoctorIdForUser(actor.id);
      if (!doctorId) return [];
      where.AND = [
        {
          OR: [
            { appointments: { some: { doctorId } } },
            { consultations: { some: { doctorId } } },
            { admissions: { some: { attendingDocId: doctorId } } },
          ],
        },
      ];
    }

    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { patientCode: { contains: q, mode: 'insensitive' } },
        { firstName: { contains: q, mode: 'insensitive' } },
        { lastName: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
      ];
    }

    const take = Math.min(Math.max(limit || 50, 1), 100);
    return this.prisma.patient.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take,
      select: {
        id: true,
        patientCode: true,
        firstName: true,
        lastName: true,
        gender: true,
        ageYears: true,
        bloodGroup: true,
        phone: true,
        email: true,
        city: true,
        createdAt: true,
      },
    });
  }

  async getById(id: string, actor?: AuthenticatedUser) {
    let usedBreakGlass = false;
    if (this.isDoctorOnly(actor) && actor) {
      const doctorId = await this.getDoctorIdForUser(actor.id);
      if (!doctorId) {
        throw new ForbiddenException('Doctor profile not linked');
      }
      const assigned = await this.prisma.patient.findFirst({
        where: {
          id,
          deletedAt: null,
          OR: [
            { appointments: { some: { doctorId } } },
            { consultations: { some: { doctorId } } },
            { admissions: { some: { attendingDocId: doctorId } } },
          ],
        },
        select: { id: true },
      });
      if (!assigned) {
        // Phase 3: break-glass grant (mandatory reason, 15-min window)
        // may authorize this read; helper throws Forbidden otherwise.
        usedBreakGlass = await assertDoctorRecordAccess(
          this.prisma,
          this.audit,
          actor,
          false,
          'patient',
          id,
        );
      }
    }

    const canSeeClinical =
      !actor ||
      actor.roles.some((r) =>
        ['SUPER_ADMIN', 'HOSPITAL_MANAGER', 'DOCTOR', 'WARD_NURSE'].includes(r),
      );
    const canSeeLabs =
      !actor ||
      canSeeClinical ||
      actor.roles.some((r) => ['LAB_TECHNICIAN', 'LAB_ADMIN'].includes(r));
    const canSeeRx =
      !actor || canSeeClinical || actor.roles.includes('PHARMACIST');
    const canSeeBilling =
      !actor ||
      actor.permissions.includes('billing:read') ||
      actor.roles.includes('SUPER_ADMIN');

    const patient = await this.prisma.patient.findFirst({
      where: { id, deletedAt: null },
      include: {
        appointments: {
          orderBy: { scheduledAt: 'desc' },
          take: 25,
          include: {
            doctor: { include: { staff: { select: { firstName: true, lastName: true } } } },
            department: { select: { name: true } },
          },
        },
        encounters: {
          orderBy: { startedAt: 'desc' },
          take: 25,
        },
        consultations: canSeeClinical
          ? {
              orderBy: { consultationDate: 'desc' },
              take: 25,
              include: {
                doctor: { include: { staff: { select: { firstName: true, lastName: true } } } },
              },
            }
          : false,
        admissions: {
          orderBy: { admittedAt: 'desc' },
          take: 25,
          include: {
            attendingDoc: { include: { staff: { select: { firstName: true, lastName: true } } } },
            bedAllocations: { include: { bed: { include: { ward: true } } } },
          },
        },
        labOrders: canSeeLabs
          ? {
              orderBy: { orderedAt: 'desc' },
              take: 25,
              include: { items: { include: { labTest: true, results: true } } },
            }
          : false,
        prescriptions: canSeeRx
          ? {
              orderBy: { createdAt: 'desc' },
              take: 25,
              include: {
                items: true,
                consultation: {
                  include: {
                    doctor: { include: { staff: { select: { firstName: true, lastName: true } } } },
                  },
                },
              },
            }
          : false,
        invoices: canSeeBilling
          ? {
              orderBy: { issuedAt: 'desc' },
              take: 25,
              include: { payments: true, refunds: true },
            }
          : false,
      },
    });
    if (!patient) throw new NotFoundException('Patient not found');

    // Phase 3: PHI read auditing (DPDP accountability).
    if (actor) {
      await this.audit.log({
        userId: actor.id,
        action: 'PHI_PATIENT_VIEW',
        entityType: 'patient',
        entityId: id,
        metadata: { breakGlass: usedBreakGlass },
      });
    }

    if (!canSeeClinical) {
      return { ...patient, allergies: null, medicalHistory: null };
    }
    return patient;
  }

  async create(
    input: {
      firstName: string;
      lastName: string;
      gender: string;
      ageYears?: number;
      dateOfBirth?: string;
      bloodGroup?: string;
      phone: string;
      alternatePhone?: string;
      email?: string;
      address?: string;
      city?: string;
      emergencyContact?: string;
      emergencyPhone?: string;
      allergies?: string;
      medicalHistory?: string;
      confirmDuplicate?: boolean;
    },
    actorId: string,
    ipAddress?: string,
  ) {
    if (!input.confirmDuplicate) {
      const dupOr: Prisma.PatientWhereInput[] = [
        {
          phone: input.phone.trim(),
          firstName: { equals: input.firstName.trim(), mode: 'insensitive' },
        },
        {
          phone: input.phone.trim(),
          lastName: { equals: input.lastName.trim(), mode: 'insensitive' },
        },
      ];
      if (input.email && input.email.trim()) {
        dupOr.push({ email: { equals: input.email.trim(), mode: 'insensitive' } });
      }
      const potentialDup = await this.prisma.patient.findFirst({
        where: {
          deletedAt: null,
          OR: dupOr,
        },
      });
      if (potentialDup) {
        throw new ConflictException({
          message: `Potential duplicate patient found: ${potentialDup.firstName} ${potentialDup.lastName} (${potentialDup.patientCode})`,
          code: 'POTENTIAL_DUPLICATE',
          existingPatient: {
            id: potentialDup.id,
            patientCode: potentialDup.patientCode,
            firstName: potentialDup.firstName,
            lastName: potentialDup.lastName,
            phone: potentialDup.phone,
          },
        });
      }
    }

    const patient = await this.prisma.patient.create({
      data: {
        patientCode: await this.nextPatientCode(),
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        gender: input.gender,
        ageYears: input.ageYears ?? null,
        dateOfBirth: input.dateOfBirth ? new Date(input.dateOfBirth) : null,
        bloodGroup: input.bloodGroup || null,
        phone: input.phone.trim(),
        alternatePhone: input.alternatePhone || null,
        email: input.email || null,
        address: input.address || null,
        city: input.city || null,
        emergencyContact: input.emergencyContact || null,
        emergencyPhone: input.emergencyPhone || null,
        allergies: input.allergies || null,
        medicalHistory: input.medicalHistory || null,
      },
    });

    await this.audit.log({
      userId: actorId,
      action: 'PATIENT_CREATED',
      entityType: 'patient',
      entityId: patient.id,
      metadata: { patientCode: patient.patientCode },
      ipAddress,
    });

    return patient;
  }

  async update(
    id: string,
    input: Partial<{
      firstName: string;
      lastName: string;
      gender: string;
      ageYears: number;
      dateOfBirth: string;
      bloodGroup: string;
      phone: string;
      alternatePhone: string;
      email: string;
      address: string;
      city: string;
      emergencyContact: string;
      emergencyPhone: string;
      allergies: string;
      medicalHistory: string;
    }>,
    actorId: string,
    ipAddress?: string,
  ) {
    const existing = await this.prisma.patient.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException('Patient not found');

    const { dateOfBirth, ...rest } = input;
    const data: Prisma.PatientUpdateInput = {
      ...rest,
      ...(dateOfBirth ? { dateOfBirth: new Date(dateOfBirth) } : {}),
    };

    const updated = await this.prisma.patient.update({
      where: { id },
      data,
    });

    await this.audit.log({
      userId: actorId,
      action: 'PATIENT_UPDATED',
      entityType: 'patient',
      entityId: id,
      ipAddress,
    });

    return updated;
  }
}
