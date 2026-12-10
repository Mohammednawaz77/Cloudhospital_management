import React from 'react';

const TONES = {
  success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  warning: 'bg-amber-50 text-amber-700 border-amber-200',
  danger: 'bg-red-50 text-red-700 border-red-200',
  info: 'bg-sky-50 text-sky-700 border-sky-200',
  neutral: 'bg-slate-100 text-slate-600 border-slate-200',
  brand: 'bg-medical-50 text-medical-700 border-medical-100',
} as const;

export type BadgeTone = keyof typeof TONES;

export function toneForStatus(status: string | null | undefined): BadgeTone {
  switch ((status || '').toUpperCase()) {
    case 'PAID':
    case 'ACTIVE':
    case 'VERIFIED':
    case 'COMPLETED':
    case 'DISPENSED':
    case 'AVAILABLE':
      return 'success';
    case 'PARTIAL':
    case 'PENDING':
    case 'PENDING_VERIFICATION':
    case 'RESERVED':
    case 'PROCESSING':
    case 'DRAFT':
      return 'warning';
    case 'VOID':
    case 'REJECTED':
    case 'CANCELLED':
    case 'CANCELED':
    case 'OVERDUE':
    case 'FAILED':
    case 'SUSPENDED':
    case 'OCCUPIED':
      return 'danger';
    case 'ISSUED':
    case 'OPEN':
    case 'CHECKED_IN':
    case 'SCHEDULED':
      return 'info';
    default:
      return 'neutral';
  }
}

interface StatusBadgeProps {
  tone?: BadgeTone;
  status?: string;
  className?: string;
  children?: React.ReactNode;
}

export function StatusBadge({ tone, status, className = '', children }: StatusBadgeProps) {
  const resolved = tone || toneForStatus(status);
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${TONES[resolved]} ${className}`}
    >
      {children ?? status}
    </span>
  );
}
