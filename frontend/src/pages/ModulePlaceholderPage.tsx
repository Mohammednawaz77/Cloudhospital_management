import React from 'react';
import { Construction } from 'lucide-react';

interface Props {
  title: string;
  phase: string;
  description: string;
}

export function ModulePlaceholderPage({ title, phase, description }: Props) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-8 shadow-sm max-w-2xl">
      <div className="flex items-start gap-4">
        <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
          <Construction className="w-6 h-6" />
        </div>
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 text-xs font-semibold border border-amber-200 mb-2">
            Scheduled for {phase}
          </span>
          <h1 className="text-xl font-bold text-slate-900">{title}</h1>
          <p className="text-sm text-slate-600 mt-1">{description}</p>
        </div>
      </div>
    </div>
  );
}
