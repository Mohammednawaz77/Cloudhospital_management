import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { generateCode } from '../common/utils/code-generator';

@Injectable()
export class PatientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(search?: string, gender?: string) {
    const where: Prisma.PatientWhereInput = { deletedAt: null };
    if (gender) where.gender = gender;
    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { patientCode: { contains: q, mode: 'insensitive' } },
        { firstName: { contains: q, mode: 'insensitive' } },
        { lastName: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
      ];
    }

    return this.prisma.patient.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async getById(id: string) {
    const patient = await this.prisma.patient.findFirst({
      where: { id, deletedAt: null },
      include: {
        appointments: {
          orderBy: { scheduledAt: 'desc' },
          take: 20,
          include: {
            doctor: { include: { staff: { select: { firstName: true, lastName: true } } } },
            department: { select: { name: true } },
          },
        },
        consultations: {
          orderBy: { consultationDate: 'desc' },
          take: 20,
          include: {
            doctor: { include: { staff: { select: { firstName: true, lastName: true } } } },
          },
        },
        admissions: {
          orderBy: { admittedAt: 'desc' },
          take: 20,
          include: {
            bedAllocations: { include: { bed: { include: { ward: true } } } },
          },
        },
        labOrders: {
          orderBy: { orderedAt: 'desc' },
          take: 20,
          include: { items: { include: { labTest: true, results: true } } },
        },
        prescriptions: {
          orderBy: { createdAt: 'desc' },
          take: 20,
          include: { items: true },
        },
        invoices: {
          orderBy: { issuedAt: 'desc' },
          take: 20,
          include: { payments: true },
        },
      },
    });
    if (!patient) throw new NotFoundException('Patient not found');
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
      const potentialDup = await this.prisma.patient.findFirst({
        where: {
          deletedAt: null,
          phone: input.phone.trim(),
          firstName: { equals: input.firstName.trim(), mode: 'insensitive' },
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
        patientCode: generateCode('PAT'),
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
      bloodGroup: string;
      phone: string;
      email: string;
      address: string;
      city: string;
      allergies: string;
      medicalHistory: string;
    }>,
    actorId: string,
    ipAddress?: string,
  ) {
    const existing = await this.prisma.patient.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException('Patient not found');

    const updated = await this.prisma.patient.update({
      where: { id },
      data: input,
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
