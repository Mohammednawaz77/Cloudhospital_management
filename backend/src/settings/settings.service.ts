import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getHospitalSettings() {
    const settings = await this.prisma.hospitalSetting.findFirst();
    if (!settings) {
      return {
        hospitalName: 'CloudHospital',
        tagline: 'Hospital Management & Operations ERP',
        currencyCode: 'INR',
        currencySymbol: '₹',
        timezone: 'Asia/Kolkata',
      };
    }
    return settings;
  }

  async updateHospitalSettings(
    data: {
      hospitalName: string;
      tagline?: string;
      registrationNumber?: string;
      addressLine1: string;
      addressLine2?: string;
      city: string;
      state: string;
      postalCode: string;
      country: string;
      phone: string;
      email?: string;
      website?: string;
      logoUrl?: string;
      currencyCode: string;
      currencySymbol: string;
      timezone: string;
    },
    actorId: string,
    ipAddress?: string,
  ) {
    const existing = await this.prisma.hospitalSetting.findFirst();
    const updated = existing
      ? await this.prisma.hospitalSetting.update({
          where: { id: existing.id },
          data,
        })
      : await this.prisma.hospitalSetting.create({ data });

    await this.audit.log({
      userId: actorId,
      action: 'HOSPITAL_SETTINGS_UPDATED',
      entityType: 'hospital_settings',
      entityId: updated.id,
      ipAddress,
    });

    return updated;
  }
}
