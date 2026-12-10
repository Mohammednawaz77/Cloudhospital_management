import { Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Dialog } from './Dialog';

export interface PaletteItem {
  label: string;
  to: string;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: PaletteItem[];
  onNavigate: (to: string) => void;
}

export function CommandPalette({ open, onOpenChange, items, onNavigate }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setIndex(0);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((i) => i.label.toLowerCase().includes(q)) : items;
  }, [items, query]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  const choose = (to: string) => {
    onOpenChange(false);
    onNavigate(to);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Go to…" wide>
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search pages…"
          aria-label="Search pages"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIndex((i) => Math.min(i + 1, filtered.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              const item = filtered[index];
              if (item) choose(item.to);
            }
          }}
          className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-medical-500 focus:border-medical-500"
        />
      </div>
      <ul className="mt-3 max-h-72 overflow-y-auto space-y-0.5" role="listbox" aria-label="Pages">
        {filtered.map((item, i) => (
          <li key={`${item.to}-${item.label}`}>
            <button
              type="button"
              role="option"
              aria-selected={i === index}
              onMouseEnter={() => setIndex(i)}
              onClick={() => choose(item.to)}
              className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
                i === index ? 'bg-medical-50 text-medical-800' : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              {item.label}
            </button>
          </li>
        ))}
        {filtered.length === 0 && (
          <li className="px-3 py-2 text-sm text-slate-500">No matching pages</li>
        )}
      </ul>
    </Dialog>
  );
}
