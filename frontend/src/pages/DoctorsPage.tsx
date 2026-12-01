import React, { useEffect, useState } from 'react';
import { Stethoscope } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';

export function DoctorsPage() {
  const { hospital } = useAuth();
  const [doctors, setDoctors] = useState<Array<{ id: string; registrationNumber: string; specialization: string; qualification: string; consultationFee: string; isAvailable: boolean; staff: { firstName: string; lastName: string; phone: string }; department: { name: string } }>>([]);

  useEffect(() => {
    apiFetch<typeof doctors>('/doctors').then(setDoctors);
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Doctors</h1>
        <p className="text-sm text-slate-500">Medical staff profiles, specializations, and consultation fees</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {doctors.map((d) => (
          <div key={d.id} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-2">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-medical-50 text-medical-600 flex items-center justify-center">
                <Stethoscope className="w-5 h-5" />
              </div>
              <div>
                <div className="font-bold text-slate-900">Dr. {d.staff.firstName} {d.staff.lastName}</div>
                <div className="text-xs text-medical-700 font-medium">{d.specialization} • {d.department.name}</div>
              </div>
            </div>
            <div className="text-xs text-slate-600 pt-2 space-y-1">
              <div><span className="font-semibold">Qualification:</span> {d.qualification}</div>
              <div><span className="font-semibold">Reg No:</span> {d.registrationNumber}</div>
              <div><span className="font-semibold">Consultation Fee:</span> {hospital.currencySymbol}{d.consultationFee}</div>
              <div><span className="font-semibold">Phone:</span> {d.staff.phone}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
