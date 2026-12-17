import React, { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';

interface AutocompleteProps<T> {
  value: string;
  onChange: (id: string) => void;
  fetchItems: (query: string) => Promise<T[]>;
  getId: (item: T) => string;
  getLabel: (item: T) => string;
  getSubLabel?: (item: T) => string;
  placeholder?: string;
  minChars?: number;
  debounceMs?: number;
  required?: boolean;
  allowEmpty?: boolean;
  emptyLabel?: string;
  emptyValue?: string;
}

export function Autocomplete<T>({
  value,
  onChange,
  fetchItems,
  getId,
  getLabel,
  getSubLabel,
  placeholder = 'Search...',
  minChars = 2,
  debounceMs = 250,
  required,
  allowEmpty,
  emptyLabel,
  emptyValue = '',
}: AutocompleteProps<T>) {
  const [text, setText] = useState('');
  const [items, setItems] = useState<T[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const seqRef = useRef(0);
  const selectedRef = useRef<T | null>(null);
  const fetchRef = useRef(fetchItems);
  fetchRef.current = fetchItems;

  useEffect(() => {
    if (!value) {
      setText('');
      selectedRef.current = null;
    }
  }, [value]);

  useEffect(() => {
    const q = text.trim();
    if (q.length < minChars) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const seq = ++seqRef.current;
    const timer = setTimeout(async () => {
      try {
        const res = await fetchRef.current(q);
        if (seq === seqRef.current) {
          setItems(res);
          setOpen(true);
        }
      } catch {
        if (seq === seqRef.current) setItems([]);
      } finally {
        if (seq === seqRef.current) setLoading(false);
      }
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [text, minChars, debounceMs]);

  const handleSelect = (item: T) => {
    selectedRef.current = item;
    setText(getLabel(item));
    setOpen(false);
    onChange(getId(item));
  };

  return (
    <div className="relative">
      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
      <input
        required={required}
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          if (selectedRef.current && getLabel(selectedRef.current) !== e.target.value) {
            selectedRef.current = null;
            onChange('');
          }
        }}
        onFocus={() => items.length > 0 && setOpen(true)}
        className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-medical-500 focus:border-medical-500"
      />
      {open && (items.length > 0 || loading) && (
        <div className="absolute z-20 mt-1 w-full max-h-60 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg divide-y divide-slate-100">
          {loading && items.length === 0 && (
            <div className="px-3 py-2 text-sm text-slate-400">Searching...</div>
          )}
          {allowEmpty && (
            <button
              type="button"
              onClick={() => {
                setText(emptyLabel || '');
                setOpen(false);
                onChange(emptyValue);
              }}
              className="w-full text-left px-3 py-2 hover:bg-medical-50 text-sm flex items-center justify-between gap-2 border-b border-slate-100"
            >
              <span className="font-medium text-slate-800">{emptyLabel || 'None'}</span>
            </button>
          )}
          {items.map((it) => (
            <button
              key={getId(it)}
              type="button"
              onClick={() => handleSelect(it)}
              className="w-full text-left px-3 py-2 hover:bg-medical-50 text-sm flex items-center justify-between gap-2"
            >
              <span className="font-medium text-slate-800">{getLabel(it)}</span>
              {getSubLabel && (
                <span className="text-xs text-slate-500 shrink-0">{getSubLabel(it)}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}