import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Button } from './Button';

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}

export function Dialog({ open, onOpenChange, title, description, children, footer, wide = false }: DialogProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-900/50 print:hidden" />
        <DialogPrimitive.Content
          aria-describedby={description ? undefined : undefined}
          className={`fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] ${
            wide ? 'max-w-5xl' : 'max-w-md'
          } max-h-[90vh] overflow-y-auto -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 print:hidden`}
        >
          <div className="flex items-start justify-between gap-4 mb-4">
            <div className="min-w-0">
              <DialogPrimitive.Title className="text-base font-bold text-slate-900">
                {title}
              </DialogPrimitive.Title>
              {description && (
                <DialogPrimitive.Description className="text-sm text-slate-500 mt-1">
                  {description}
                </DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-medical-500"
              >
                <X className="w-5 h-5" />
              </button>
            </DialogPrimitive.Close>
          </div>
          {children}
          {footer && <div className="flex justify-end gap-2 mt-5">{footer}</div>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!busy) onOpenChange(o);
      }}
      title={title}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button type="button" variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm text-slate-600">{message}</div>
    </Dialog>
  );
}

interface PromptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  label: string;
  multiline?: boolean;
  inputType?: 'text' | 'number';
  initialValue?: string;
  placeholder?: string;
  required?: boolean;
  confirmLabel?: string;
  busy?: boolean;
  onSubmit: (value: string) => void;
}

export function PromptDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  multiline = false,
  inputType = 'text',
  initialValue = '',
  placeholder,
  required = true,
  confirmLabel = 'Submit',
  busy = false,
  onSubmit,
}: PromptDialogProps) {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (open) setValue(initialValue);
  }, [open, initialValue]);

  const canSubmit = !required || value.trim().length > 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!busy) onOpenChange(o);
      }}
      title={title}
      description={description}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="prompt-dialog-form"
            variant="primary"
            disabled={!canSubmit}
            loading={busy}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form
        id="prompt-dialog-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSubmit) onSubmit(value.trim());
        }}
      >
        <label htmlFor="prompt-dialog-input" className="block text-sm font-medium text-slate-700 mb-1.5">
          {label}
          {required && <span className="text-red-500"> *</span>}
        </label>
        {multiline ? (
          <textarea
            id="prompt-dialog-input"
            autoFocus
            rows={4}
            value={value}
            placeholder={placeholder}
            onChange={(e) => setValue(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-medical-500 focus:border-medical-500"
          />
        ) : (
          <input
            id="prompt-dialog-input"
            autoFocus
            type={inputType}
            value={value}
            placeholder={placeholder}
            onChange={(e) => setValue(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-medical-500 focus:border-medical-500"
          />
        )}
      </form>
    </Dialog>
  );
}
