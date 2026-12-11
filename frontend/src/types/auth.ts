export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  email: string | null;
  roles: string[];
  permissions: string[];
  mustChangePassword?: boolean;
  totpEnabled?: boolean;
}

export interface HospitalSettings {
  id?: string;
  hospitalName: string;
  tagline?: string | null;
  registrationNumber?: string | null;
  addressLine1?: string;
  addressLine2?: string | null;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  phone?: string;
  email?: string | null;
  website?: string | null;
  logoUrl?: string | null;
  currencyCode: string;
  currencySymbol: string;
  timezone: string;
}
