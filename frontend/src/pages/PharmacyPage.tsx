import React, { useEffect, useState } from 'react';
import { Plus, Printer, RotateCcw, ShoppingCart, Package, ArrowUpDown, Search, AlertTriangle, Calendar, Pill, Wallet, Banknote, CreditCard, FileSpreadsheet } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { PharmacyInvoicePrintSheet, PharmacyPrintSale } from '../components/PharmacyInvoicePrintSheet';
import { PromptDialog } from '../components/ui/Dialog';
import { Autocomplete } from '../components/Autocomplete';

interface Medicine {
  id: string;
  code: string;
  brandName: string;
  genericName: string;
  category: string;
  dosageForm: string;
  strength: string | null;
  taxPercent: string;
  totalStock: number;
  baseUnit: string;
  packName: string | null;
  packSize: number;
  unitPrice: string | null;
  packPrice: string | null;
  reorderLevel: number;
}

interface PharmacySale {
  id: string;
  saleNumber: string;
  totalAmount: string;
  status: string;
  soldAt: string;
  customerName: string | null;
  patient: { patientCode: string; firstName: string; lastName: string } | null;
  items: Array<{ quantity: number; unitPrice?: string; lineTotal?: string; medicine: { brandName: string; code: string } }>;
}

interface ActivePrescription {
  id: string;
  createdAt: string;
  notes: string | null;
  patient: { id: string; patientCode: string; firstName: string; lastName: string };
  consultation: { doctor: { staff: { firstName: string; lastName: string } } };
  items: Array<{
    id: string;
    medicineId: string | null;
    medicineName: string;
    dosage: string;
    frequency: string;
    duration: string;
    quantity: number;
  }>;
}

interface PatientOption {
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string;
  phone: string;
}

interface StockBatch {
  id: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  sellingPrice: string;
  medicine: { id: string; brandName: string; code: string; baseUnit: string; reorderLevel: number };
}

type PharmacyTab = 'dispense' | 'medicines' | 'stock' | 'collections';

export function PharmacyPage() {
  const { hospital, hasPermission } = useAuth();
  const [activeTab, setActiveTab] = useState<PharmacyTab>('dispense');

  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [sales, setSales] = useState<PharmacySale[]>([]);
  const [prescriptions, setPrescriptions] = useState<ActivePrescription[]>([]);
  const [stockBatches, setStockBatches] = useState<StockBatch[]>([]);

  const [showAddMed, setShowAddMed] = useState(false);
  const [medForm, setMedForm] = useState({
    code: '',
    brandName: '',
    genericName: '',
    category: 'Analgesic',
    dosageForm: 'Tablet',
    strength: '500mg',
    taxPercent: '5',
    baseUnit: 'Tablet',
    packName: 'Strip',
    packSize: '10',
    unitPrice: '',
    packPrice: '',
    initialStock: '',
    expiryDate: '',
    reorderLevel: '10',
  });
  const [saleForm, setSaleForm] = useState<{ patientId: string; customerName: string; items: Array<{ medicineId: string; quantity: string; unit: 'base' | 'pack' }> }>({ patientId: '', customerName: '', items: [{ medicineId: '', quantity: '1', unit: 'base' }] });
  const [returnSaleId, setReturnSaleId] = useState<string | null>(null);
  const [returning, setReturning] = useState(false);

  const [showAddStock, setShowAddStock] = useState(false);
  const [addStockForm, setAddStockForm] = useState({ medicineId: '', quantity: '', batchNumber: '', expiryDate: '', dateAdded: new Date().toISOString().split('T')[0] });
  const [editingMedicineId, setEditingMedicineId] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [printSale, setPrintSale] = useState<PharmacyPrintSale | null>(null);

  const [stockLoaded, setStockLoaded] = useState(false);
  const [collections, setCollections] = useState<{ totals: { cash: number; upi: number; card: number; other: number; grossCollected: number; refunds: number; netCollected: number; billed: number; outstanding: number }; byMethod: Record<string, { code: string; name: string; amount: number; count: number }>; ledger: Array<any> } | null>(null);
  const [collectionsLoading, setCollectionsLoading] = useState(false);
  const [collectionsFrom, setCollectionsFrom] = useState(() => new Date().toISOString().split('T')[0]);
  const [collectionsTo, setCollectionsTo] = useState(() => new Date().toISOString().split('T')[0]);
  const [collectionsLoadedKey, setCollectionsLoadedKey] = useState('');

  const canCollections = hasPermission('pharmacy:read');

  const loadCollections = async () => {
    if (!canCollections) return;
    setCollectionsLoading(true);
    try {
      const data = await apiFetch<typeof collections>(`/pharmacy/finance/collections?from=${collectionsFrom}&to=${collectionsTo}`);
      setCollections(data);
      setCollectionsLoadedKey(`${collectionsFrom}-${collectionsTo}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load pharmacy collections');
      setCollections(null);
    } finally {
      setCollectionsLoading(false);
    }
  };

  const downloadCollectionsCsv = async () => {
    if (!canCollections) return;
    try {
      const res = await fetch(`/api/v1/pharmacy/finance/collections.csv?from=${collectionsFrom}&to=${collectionsTo}`, { credentials: 'include' });
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pharmacy-collections-${collectionsFrom}-to-${collectionsTo}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download CSV');
    }
  };

  const loadCore = async () => {
    try {
      const [m, s, rx] = await Promise.all([
        apiFetch<Medicine[]>('/pharmacy/medicines'),
        apiFetch<PharmacySale[]>('/pharmacy/sales'),
        apiFetch<ActivePrescription[]>('/pharmacy/prescriptions'),
      ]);
      setMedicines(m);
      setSales(s);
      setPrescriptions(rx);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load pharmacy data');
    }
  };

  const loadStock = async () => {
    try {
      const batches = await apiFetch<StockBatch[]>('/pharmacy/stock');
      setStockBatches(batches);
      setStockLoaded(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load stock');
    }
  };

  useEffect(() => {
    loadCore();
  }, []);

  useEffect(() => {
    if (activeTab === 'stock' && !stockLoaded) loadStock();
  }, [activeTab, stockLoaded]);

  const handleCreateMed = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const packSize = Number(medForm.packSize);
      const unitPrice = medForm.unitPrice === '' ? undefined : Number(medForm.unitPrice);
      let packPrice = medForm.packPrice === '' ? undefined : Number(medForm.packPrice);

      // Auto-calculate pack price if unit price and pack size are provided
      if (packPrice === undefined && unitPrice !== undefined && packSize > 0) {
        packPrice = unitPrice * packSize;
      }

      await apiFetch('/pharmacy/medicines', {
        method: 'POST',
        body: JSON.stringify({
          ...medForm,
          taxPercent: Number(medForm.taxPercent),
          packSize,
          unitPrice,
          packPrice,
          reorderLevel: Number(medForm.reorderLevel),
          initialStock: medForm.initialStock === '' ? undefined : Number(medForm.initialStock),
          expiryDate: medForm.expiryDate || undefined,
        }),
      });
      setShowAddMed(false);
      setEditingMedicineId(null);
      setMedForm({
        code: '',
        brandName: '',
        genericName: '',
        category: 'Analgesic',
        dosageForm: 'Tablet',
        strength: '500mg',
        taxPercent: '5',
        baseUnit: 'Tablet',
        packName: 'Strip',
        packSize: '10',
        unitPrice: '',
        packPrice: '',
        initialStock: '',
        expiryDate: '',
        reorderLevel: '10',
      });
      await loadCore();
      if (activeTab === 'stock') await loadStock();
      setMessage('Medicine created successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create medicine');
    }
  };

  const handleAddStock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await apiFetch('/pharmacy/stock', {
        method: 'POST',
        body: JSON.stringify({
          medicineId: addStockForm.medicineId,
          quantity: Number(addStockForm.quantity),
          batchNumber: addStockForm.batchNumber || undefined,
          expiryDate: addStockForm.expiryDate || undefined,
        }),
      });
      setShowAddStock(false);
      setAddStockForm({ medicineId: '', quantity: '', batchNumber: '', expiryDate: '', dateAdded: new Date().toISOString().split('T')[0] });
      await loadStock();
      await loadCore();
      setMessage('Stock added successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add stock');
    } finally {
      setSaving(false);
    }
  };

  const handleSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setMessage(null);
    const items = saleForm.items
      .filter((i) => i.medicineId)
      .map((i) => ({ medicineId: i.medicineId, quantity: Number(i.quantity), unit: i.unit }));
    if (items.length === 0) {
      setError('Add at least one medicine.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/pharmacy/sales', {
        method: 'POST',
        body: JSON.stringify({
          patientId: saleForm.patientId || undefined,
          customerName: saleForm.customerName || undefined,
          items,
        }),
      }, `pharmacy-sale:${saleForm.patientId || saleForm.customerName || 'walkin'}:${items.map((i) => `${i.medicineId}x${i.quantity}${i.unit}`).join(',')}`);
      setSaleForm({ patientId: '', customerName: '', items: [{ medicineId: '', quantity: '1', unit: 'base' }] });
      setMessage('Medicines dispensed, stock updated, and invoice recorded.');
      await loadCore();
      if (activeTab === 'stock') await loadStock();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sale failed');
    } finally {
      setSaving(false);
    }
  };

  const addMedicineLine = () =>
    setSaleForm((f) => ({ ...f, items: [...f.items, { medicineId: '', quantity: '1', unit: 'base' }] }));
  const removeMedicineLine = (idx: number) =>
    setSaleForm((f) => ({ ...f, items: f.items.filter((_, i) => i !== idx) }));
  const updateMedicineLine = (idx: number, patch: Partial<{ medicineId: string; quantity: string; unit: 'base' | 'pack' }>) =>
    setSaleForm((f) => ({ ...f, items: f.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) }));

  const dispensePrescription = async (rx: ActivePrescription) => {
    if (saving) return;
    setError(null);
    setMessage(null);
    const dispensable = rx.items
      .filter((i) => Boolean(i.medicineId))
      .map((i) => ({ medicineId: i.medicineId!, quantity: i.quantity }));

    if (dispensable.length === 0) {
      setError('Prescribed medicines are not linked to catalog items. Use the sale form below.');
      return;
    }

    setSaving(true);
    try {
      await apiFetch('/pharmacy/sales', {
        method: 'POST',
        body: JSON.stringify({
          patientId: rx.patient.id,
          prescriptionId: rx.id,
          items: dispensable,
        }),
      }, `pharmacy-rx:${rx.id}`);
      setMessage(`Prescription dispensed for ${rx.patient.firstName} ${rx.patient.lastName}.`);
      await loadCore();
      if (activeTab === 'stock') await loadStock();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to dispense prescription');
    } finally {
      setSaving(false);
    }
  };

  const handlePrint = (sale: PharmacyPrintSale) => {
    setPrintSale(sale);
    setTimeout(() => window.print(), 60);
  };

  const handleReturn = (saleId: string) => setReturnSaleId(saleId);

  const doReturn = async (reason: string) => {
    const saleId = returnSaleId;
    if (!saleId || returning) return;
    setReturning(true);
    setError(null);
    try {
      await apiFetch(`/pharmacy/sales/${saleId}/return`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setReturnSaleId(null);
      setMessage('Sale returned and batch stock restored.');
      await loadCore();
      if (activeTab === 'stock') await loadStock();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Return failed');
    } finally {
      setReturning(false);
    }
  };

  const editMedicine = (med: Medicine) => {
    setEditingMedicineId(med.id);
    setMedForm({
      code: med.code,
      brandName: med.brandName,
      genericName: med.genericName,
      category: med.category,
      dosageForm: med.dosageForm,
      strength: med.strength || '500mg',
      taxPercent: med.taxPercent,
      baseUnit: med.baseUnit,
      packName: med.packName || 'Strip',
      packSize: String(med.packSize),
      unitPrice: med.unitPrice || '',
      packPrice: med.packPrice || '',
      initialStock: '',
      expiryDate: '',
      reorderLevel: String(med.reorderLevel),
    });
    setShowAddMed(true);
  };

  const updateMedicine = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const packSize = Number(medForm.packSize);
      const unitPrice = medForm.unitPrice === '' ? undefined : Number(medForm.unitPrice);
      let packPrice = medForm.packPrice === '' ? undefined : Number(medForm.packPrice);

      if (packPrice === undefined && unitPrice !== undefined && packSize > 0) {
        packPrice = unitPrice * packSize;
      }

      await apiFetch(`/pharmacy/medicines/${editingMedicineId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...medForm,
          taxPercent: Number(medForm.taxPercent),
          packSize,
          unitPrice,
          packPrice,
          reorderLevel: Number(medForm.reorderLevel),
        }),
      });
      setShowAddMed(false);
      setEditingMedicineId(null);
      setMedForm({
        code: '',
        brandName: '',
        genericName: '',
        category: 'Analgesic',
        dosageForm: 'Tablet',
        strength: '500mg',
        taxPercent: '5',
        baseUnit: 'Tablet',
        packName: 'Strip',
        packSize: '10',
        unitPrice: '',
        packPrice: '',
        initialStock: '',
        expiryDate: '',
        reorderLevel: '10',
      });
      await loadCore();
      if (activeTab === 'stock') await loadStock();
      setMessage('Medicine updated successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update medicine');
    }
  };

  interface MedicineRef {
    id: string;
    brandName: string;
    code: string;
    baseUnit: string;
    reorderLevel: number;
  }

  const openAddStockModal = (med: MedicineRef) => {
    setAddStockForm({
      medicineId: med.id,
      quantity: '',
      batchNumber: '',
      expiryDate: '',
      dateAdded: new Date().toISOString().split('T')[0],
    });
    setShowAddStock(true);
  };

  const getStockStatus = (batch: StockBatch) => {
    const now = new Date();
    const expiry = new Date(batch.expiryDate);
    if (expiry < now) return { label: 'Expired', className: 'bg-red-50 text-red-700', icon: <AlertTriangle className="w-3 h-3" /> };
    if (batch.quantity <= 0) return { label: 'Out of Stock', className: 'bg-slate-100 text-slate-600', icon: <AlertTriangle className="w-3 h-3" /> };
    if (batch.quantity <= batch.medicine.reorderLevel) return { label: 'Low Stock', className: 'bg-amber-50 text-amber-700', icon: <AlertTriangle className="w-3 h-3" /> };
    return { label: 'In Stock', className: 'bg-emerald-50 text-emerald-700', icon: <Pill className="w-3 h-3" /> };
  };

  interface TabConfig {
    tab: PharmacyTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
    perm?: string;
  }

  const TabButton = ({ label, icon: Icon, count, tab, active, onClick }: { label: string; icon: React.ComponentType<{ className?: string }>; count?: number; tab: PharmacyTab; active: boolean; onClick: () => void }) => (
    <button onClick={onClick} className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold transition-colors ${active ? 'bg-medical-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
      <Icon className="w-4 h-4" />
      {label}
      {count !== undefined && <span className={`px-2 py-0.5 rounded-full text-xs ${active ? 'bg-white/20' : 'bg-slate-100 text-slate-600'}`}>{count}</span>}
    </button>
  );

  const visibleTabs: TabConfig[] = [
    { tab: 'dispense', label: 'Dispense', icon: ShoppingCart, perm: 'pharmacy:sell' },
    { tab: 'medicines', label: 'Medicines', icon: Package, count: medicines.length },
    { tab: 'stock', label: 'Stock', icon: ArrowUpDown, count: stockBatches.length, perm: 'pharmacy:read' },
    { tab: 'collections', label: 'Collections', icon: Wallet, perm: 'pharmacy:read' },
  ];

  const filteredTabs = visibleTabs.filter((t) => !t.perm || hasPermission(t.perm));

  return (
    <>
      <div className="space-y-6 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Pharmacy</h1>
            <p className="text-sm text-slate-500">
              Dispensing, medicine catalogue, and stock management
            </p>
          </div>
        </div>

        {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}
        {message && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{message}</div>}

        <div className="flex flex-wrap gap-2 bg-white rounded-xl border p-1 shadow-sm">
          {visibleTabs.map((t) => (
            <TabButton key={t.tab} label={t.label} icon={t.icon} count={t.count} tab={t.tab} active={activeTab === t.tab} onClick={() => setActiveTab(t.tab)} />
          ))}
        </div>

        {activeTab === 'dispense' && (
          <>
            {prescriptions.length > 0 && (
              <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
                <div className="px-5 py-3 border-b bg-slate-50 font-semibold text-sm">
                  Active Doctor Prescriptions ({prescriptions.length})
                </div>
                <div className="divide-y divide-slate-100">
                  {prescriptions.map((rx) => (
                    <div key={rx.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                      <div>
                        <div className="font-medium text-slate-900">
                          {rx.patient.firstName} {rx.patient.lastName}{' '}
                          <span className="text-xs text-slate-500">({rx.patient.patientCode})</span>
                          <span className="text-xs text-slate-400 ml-2">
                            • Prescribed by Dr. {rx.consultation.doctor.staff.firstName} {rx.consultation.doctor.staff.lastName}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          {rx.items.map((i) => `${i.medicineName} (${i.dosage}, ${i.frequency}, Qty: ${i.quantity})`).join(' • ')}
                        </div>
                      </div>
                      {hasPermission('pharmacy:sell') && (
                        <button
                          onClick={() => dispensePrescription(rx)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" /> Dispense Prescription
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {hasPermission('pharmacy:sell') && (
              <form onSubmit={handleSale} className="bg-white rounded-xl border p-5 shadow-sm space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Patient (blank = Walk-in)</label>
                    <Autocomplete<PatientOption>
                      value={saleForm.patientId}
                      onChange={(id) => setSaleForm({ ...saleForm, patientId: id })}
                      fetchItems={(q) => apiFetch<PatientOption[]>(`/patients?search=${encodeURIComponent(q)}&limit=20`)}
                      getId={(p) => p.id}
                      getLabel={(p) => `${p.firstName} ${p.lastName}`}
                      getSubLabel={(p) => p.patientCode}
                      placeholder="Search patient name / ID / mobile"
                    />
                  </div>
                  <input placeholder="Walk-in Name (if any)" value={saleForm.customerName} onChange={(e) => setSaleForm({ ...saleForm, customerName: e.target.value })} className="px-3 py-2 rounded-lg border text-sm self-end" />
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-600">Medicines</label>
                  {saleForm.items.map((line, idx) => {
                    const med = medicines.find((m) => m.id === line.medicineId);
                    const packSize = med?.packSize && med.packSize > 0 ? med.packSize : 1;
                    const canPack = Boolean(med?.packName) && packSize > 1;
                    const qty = Number(line.quantity) || 0;
                    const baseQty = line.unit === 'pack' ? qty * packSize : qty;
                    const perBase =
                      line.unit === 'pack'
                        ? med?.packPrice != null
                          ? Number(med.packPrice) / packSize
                          : Number(med?.unitPrice ?? 0)
                        : Number(med?.unitPrice ?? 0);
                    const lineTotal = baseQty * perBase;
                    return (
                      <div key={idx} className="flex flex-wrap items-center gap-2">
                        <select required value={line.medicineId} onChange={(e) => updateMedicineLine(idx, { medicineId: e.target.value, unit: 'base' })} className="flex-1 min-w-[12rem] px-3 py-2 rounded-lg border text-sm bg-white">
                          <option value="">Select Medicine *</option>
                          {medicines.map((m) => <option key={m.id} value={m.id}>{m.brandName} (Stock: {m.totalStock} {m.baseUnit})</option>)}
                        </select>
                        {canPack && (
                          <select value={line.unit} onChange={(e) => updateMedicineLine(idx, { unit: e.target.value as 'base' | 'pack' })} className="px-2 py-2 rounded-lg border text-sm bg-white">
                            <option value="base">{med?.baseUnit}</option>
                            <option value="pack">{med?.packName} ({packSize})</option>
                          </select>
                        )}
                        <input required type="number" min="1" value={line.quantity} onChange={(e) => updateMedicineLine(idx, { quantity: e.target.value })} className="w-20 px-3 py-2 rounded-lg border text-sm" />
                        <span className="text-xs text-slate-500 w-28 text-right">{lineTotal.toFixed(2)} {hospital.currencySymbol}</span>
                        {saleForm.items.length > 1 && (
                          <button type="button" onClick={() => removeMedicineLine(idx)} className="text-red-600 text-xs font-medium px-1">Remove</button>
                        )}
                      </div>
                    );
                  })}
                  <button type="button" onClick={addMedicineLine} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-medical-50 text-medical-700 text-xs font-semibold border border-medical-100">
                    <Plus className="w-3.5 h-3.5" /> Add another medicine
                  </button>
                </div>

                <div className="flex justify-end">
                  <button type="submit" disabled={saving} className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold">
                    <ShoppingCart className="w-4 h-4" /> {saving ? 'Dispensing...' : 'Dispense & Bill'}
                  </button>
                </div>
              </form>
            )}

            <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
              <div className="px-5 py-3 border-b bg-slate-50 font-semibold text-sm">Recent Pharmacy Sales</div>
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Sale No</th>
                    <th className="px-4 py-3">Customer / Patient</th>
                    <th className="px-4 py-3">Items</th>
                    <th className="px-4 py-3">Total</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sales.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-medical-700">{s.saleNumber}</td>
                      <td className="px-4 py-3">{s.patient ? `${s.patient.firstName} ${s.patient.lastName}` : (s.customerName || 'Walk-in')}</td>
                      <td className="px-4 py-3 text-xs">{s.items.map((i) => `${i.medicine.brandName} ×${i.quantity}`).join(', ')}</td>
                      <td className="px-4 py-3 font-semibold">{hospital.currencySymbol}{s.totalAmount}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${s.status === 'RETURNED' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>
                          {s.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-1">
                        <button
                          onClick={() => handlePrint(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-medical-50 text-medical-700 text-xs font-medium hover:bg-medical-100"
                        >
                          <Printer className="w-3.5 h-3.5" /> Print
                        </button>
                        {hasPermission('pharmacy:sell') && s.status !== 'RETURNED' && (
                          <button onClick={() => handleReturn(s.id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-50 text-amber-700 text-xs font-medium hover:bg-amber-100">
                            <RotateCcw className="w-3.5 h-3.5" /> Return
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {activeTab === 'medicines' && (
          <>
            {hasPermission('pharmacy:sell') && (
              <div className="flex justify-between items-center mb-4">
                <h2 className="font-semibold text-slate-800">Medicine Catalogue ({medicines.length})</h2>
                <button onClick={() => { setShowAddMed(true); setEditingMedicineId(null); setMedForm({ code: '', brandName: '', genericName: '', category: 'Analgesic', dosageForm: 'Tablet', strength: '500mg', taxPercent: '5', baseUnit: 'Tablet', packName: 'Strip', packSize: '10', unitPrice: '', packPrice: '', initialStock: '', expiryDate: '', reorderLevel: '10' }); }} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
                  <Plus className="w-4 h-4" /> Add Medicine
                </button>
              </div>
            )}

            {(showAddMed || editingMedicineId) && (
              <form onSubmit={editingMedicineId ? updateMedicine : handleCreateMed} className="bg-white rounded-xl border p-5 shadow-sm grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                <input required placeholder="Medicine Code (e.g. MED-PARA) *" value={medForm.code} onChange={(e) => setMedForm({ ...medForm, code: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
                <input required placeholder="Brand Name *" value={medForm.brandName} onChange={(e) => setMedForm({ ...medForm, brandName: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
                <input required placeholder="Generic Name *" value={medForm.genericName} onChange={(e) => setMedForm({ ...medForm, genericName: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
                <input required placeholder="Category *" value={medForm.category} onChange={(e) => setMedForm({ ...medForm, category: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
                <input required placeholder="Dosage Form *" value={medForm.dosageForm} onChange={(e) => setMedForm({ ...medForm, dosageForm: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
                <input placeholder="Strength" value={medForm.strength} onChange={(e) => setMedForm({ ...medForm, strength: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
                <input placeholder="Tax %" type="number" value={medForm.taxPercent} onChange={(e) => setMedForm({ ...medForm, taxPercent: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Base Unit (smallest)</label>
                  <input required placeholder="Tablet / Capsule / ml" value={medForm.baseUnit} onChange={(e) => setMedForm({ ...medForm, baseUnit: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Pack Name</label>
                  <input placeholder="Strip / Bottle / Box" value={medForm.packName} onChange={(e) => setMedForm({ ...medForm, packName: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Pack Size (units per pack)</label>
                  <input type="number" min="1" placeholder="10" value={medForm.packSize} onChange={(e) => setMedForm({ ...medForm, packSize: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Price per Base Unit</label>
                  <input type="number" min="0" step="0.01" placeholder="2.00" value={medForm.unitPrice} onChange={(e) => setMedForm({ ...medForm, unitPrice: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Price per Pack (auto)</label>
                  <input type="number" min="0" step="0.01" placeholder="Auto = Unit × Pack Size" value={medForm.packPrice} onChange={(e) => setMedForm({ ...medForm, packPrice: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Initial Stock Qty</label>
                  <input type="number" min="0" placeholder="100" value={medForm.initialStock} onChange={(e) => setMedForm({ ...medForm, initialStock: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Expiry Date</label>
                  <input type="date" value={medForm.expiryDate} onChange={(e) => setMedForm({ ...medForm, expiryDate: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Low Stock Alert Qty</label>
                  <input type="number" min="0" placeholder="10" value={medForm.reorderLevel} onChange={(e) => setMedForm({ ...medForm, reorderLevel: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                </div>
                <div className="lg:col-span-4 flex gap-2">
                  <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">{editingMedicineId ? 'Update Medicine' : 'Save Medicine'}</button>
                  <button type="button" onClick={() => { setShowAddMed(false); setEditingMedicineId(null); setMedForm({ code: '', brandName: '', genericName: '', category: 'Analgesic', dosageForm: 'Tablet', strength: '500mg', taxPercent: '5', baseUnit: 'Tablet', packName: 'Strip', packSize: '10', unitPrice: '', packPrice: '', initialStock: '', expiryDate: '', reorderLevel: '10' }); }} className="px-4 py-2 rounded-lg border text-sm">Cancel</button>
                </div>
              </form>
            )}

            <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Brand / Generic</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Form / Strength</th>
                    <th className="px-4 py-3">Unit / Pack</th>
                    <th className="px-4 py-3">Prices</th>
                    <th className="px-4 py-3">Stock</th>
                    <th className="px-4 py-3">Low Stock Alert</th>
                    <th className="px-4 py-3">Tax %</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {medicines.map((m) => (
                    <tr key={m.id}>
                      <td className="px-4 py-3 font-mono text-xs">{m.code}</td>
                      <td className="px-4 py-3"><div className="font-medium">{m.brandName}</div><div className="text-xs text-slate-500">{m.genericName}</div></td>
                      <td className="px-4 py-3 text-xs">{m.category}</td>
                      <td className="px-4 py-3 text-xs">{m.dosageForm} {m.strength ? `• ${m.strength}` : ''}</td>
                      <td className="px-4 py-3 text-xs">{m.baseUnit}{m.packName && ` / ${m.packName} (${m.packSize})`}</td>
                      <td className="px-4 py-3 text-xs">
                        {m.unitPrice != null && <div>Unit: {hospital.currencySymbol}{m.unitPrice}/{m.baseUnit}</div>}
                        {m.packPrice != null && <div>Pack: {hospital.currencySymbol}{m.packPrice}/{m.packName}</div>}
                        {m.unitPrice == null && m.packPrice == null && <span className="text-red-600">Not priced</span>}
                      </td>
                      <td className="px-4 py-3 font-medium">{m.totalStock} {m.baseUnit}</td>
                      <td className="px-4 py-3 text-xs">{m.reorderLevel} {m.baseUnit}</td>
                      <td className="px-4 py-3 text-xs">{m.taxPercent}%</td>
                      <td className="px-4 py-3 text-right">
                        <button onClick={() => editMedicine(m)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-medical-50 text-medical-700 text-xs font-medium hover:bg-medical-100">
                          <Search className="w-3.5 h-3.5" /> Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {activeTab === 'stock' && (
          <>
            <div className="flex justify-between items-center mb-4">
              <h2 className="font-semibold text-slate-800">Stock ({stockBatches.length} batches)</h2>
              {hasPermission('pharmacy:sell') && medicines.length > 0 && (
                <button onClick={() => openAddStockModal(medicines[0])} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
                  <Plus className="w-4 h-4" /> Add Stock
                </button>
              )}
            </div>

            {showAddStock && (
              <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
                <form onSubmit={handleAddStock} className="bg-white rounded-xl shadow-xl w-full max-w-md p-5">
                  <h3 className="font-semibold text-slate-900 mb-4">Add Stock</h3>
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Medicine *</label>
                      <select required value={addStockForm.medicineId} onChange={(e) => setAddStockForm({ ...addStockForm, medicineId: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm bg-white">
                        <option value="">Select Medicine</option>
                        {medicines.map((m) => <option key={m.id} value={m.id}>{m.brandName} ({m.baseUnit})</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Quantity to Add *</label>
                      <input required type="number" min="1" placeholder="Qty" value={addStockForm.quantity} onChange={(e) => setAddStockForm({ ...addStockForm, quantity: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Batch Number</label>
                      <input placeholder="Optional" value={addStockForm.batchNumber} onChange={(e) => setAddStockForm({ ...addStockForm, batchNumber: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Expiry Date</label>
                      <input type="date" value={addStockForm.expiryDate} onChange={(e) => setAddStockForm({ ...addStockForm, expiryDate: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Date Added</label>
                      <input type="date" value={addStockForm.dateAdded} onChange={(e) => setAddStockForm({ ...addStockForm, dateAdded: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 mt-5">
                    <button type="button" onClick={() => setShowAddStock(false)} className="px-4 py-2 rounded-lg border text-sm">Cancel</button>
                    <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">{saving ? 'Adding...' : 'Add Stock'}</button>
                  </div>
                </form>
              </div>
            )}

            <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Medicine</th>
                    <th className="px-4 py-3">Available Stock</th>
                    <th className="px-4 py-3">Expiry Date</th>
                    <th className="px-4 py-3">Stock Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stockBatches.map((b) => {
                    const status = getStockStatus(b);
                    return (
                      <tr key={b.id}>
                        <td className="px-4 py-3"><div className="font-medium">{b.medicine.brandName}</div><div className="text-xs text-slate-500">{b.medicine.code}</div></td>
                        <td className="px-4 py-3 font-medium">{b.quantity} {b.medicine.baseUnit}</td>
                        <td className="px-4 py-3 text-xs">{new Date(b.expiryDate).toLocaleDateString()}</td>
                        <td className="px-4 py-3"><span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${status.className}`}>{status.icon} {status.label}</span></td>
                        <td className="px-4 py-3 text-right">
                          {hasPermission('pharmacy:sell') && (
                            <button onClick={() => openAddStockModal(b.medicine)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-medical-50 text-medical-700 text-xs font-medium hover:bg-medical-100">
                              <Plus className="w-3.5 h-3.5" /> Add Stock
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {stockBatches.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-400">No stock batches. Add medicines with initial stock or use Add Stock.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
      <PromptDialog
        open={returnSaleId !== null}
        onOpenChange={(o) => {
          if (!o && !returning) setReturnSaleId(null);
        }}
        title="Return sale"
        label="Reason for pharmacy return"
        confirmLabel="Return sale"
        busy={returning}
        onSubmit={(reason) => void doReturn(reason)}
      />
      {printSale && <PharmacyInvoicePrintSheet hospital={hospital} sale={printSale} />}
    </>
  );
}