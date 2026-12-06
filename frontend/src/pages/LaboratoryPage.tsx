import React, { useEffect, useMemo, useState } from 'react';
import { FlaskConical, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { LabReportPrintSheet, LabPrintOrder } from '../components/LabReportPrintSheet';
import { Autocomplete } from '../components/Autocomplete';

interface LabParameter {
  id: string;
  name: string;
  unit: string | null;
  referenceRange: string | null;
  normalMin: number | null;
  normalMax: number | null;
}

interface LabTest {
  id: string;
  code: string;
  name: string;
  sampleType: string;
  price: string;
  isActive: boolean;
  categoryId: string;
  parameters: LabParameter[];
}

interface LabCategory {
  id: string;
  code: string;
  name: string;
}

interface LabResult {
  id: string;
  status: string;
  technicianNotes: string | null;
  parameters: Array<{ value: string; abnormalFlag: string | null; labTestParameter: { name: string } }>;
  verifications: Array<{ decision: string; comments: string | null; verifiedAt: string }>;
}

interface LabOrderItem {
  id: string;
  status: string;
  price: string;
  labTest: LabTest;
  results: LabResult[];
}

interface LabOrder {
  id: string;
  orderNumber: string;
  status: string;
  orderedAt: string;
  patient: { firstName: string; lastName: string; patientCode: string };
  items: LabOrderItem[];
}

interface SummaryOrder {
  id: string;
  orderNumber: string;
  status: string;
  orderedAt: string;
  patient: { id: string; patientCode: string; firstName: string; lastName: string };
  items: Array<{ id: string; status: string; labTest: { name: string; code: string } }>;
}

interface PatientOption {
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string;
  phone: string;
}

type Tab = 'orders' | 'create' | 'catalogue' | 'reports';
type Filter = 'ALL' | 'PENDING' | 'VERIFY' | 'DONE';
const PAGE = 30;
const newParam = () => ({ name: '', unit: '', referenceRange: '' });
const PENDING = ['ORDERED', 'PROCESSING', 'REJECTED'];

export function LaboratoryPage() {
  const { hasPermission, hospital } = useAuth();
  const currency = hospital.currencySymbol || '₹';
  const canOrder = hasPermission('lab:order_create');
  const canOrders = hasPermission('lab:sample_manage') || hasPermission('lab:result_enter') || hasPermission('lab:result_verify');
  const canCatalogue = hasPermission('lab:catalog_read');
  const canReports = hasPermission('billing:read');
  const canEnter = hasPermission('lab:result_enter');
  const canVerify = hasPermission('lab:result_verify');

  const [tab, setTab] = useState<Tab>('orders');
  const [orders, setOrders] = useState<SummaryOrder[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [hasMore, setHasMore] = useState(false);
  const [filter, setFilter] = useState<Filter>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [tests, setTests] = useState<LabTest[]>([]);
  const [categories, setCategories] = useState<LabCategory[]>([]);
  const [catalogueLoaded, setCatalogueLoaded] = useState(false);

  const [entry, setEntry] = useState<LabOrder | null>(null);
  const [entryLoading, setEntryLoading] = useState(false);
  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [itemNotes, setItemNotes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [priceValue, setPriceValue] = useState('');

  const [finance, setFinance] = useState<any | null>(null);
  const [patientWise, setPatientWise] = useState<any[]>([]);
  const [reportFrom, setReportFrom] = useState('');
  const [reportTo, setReportTo] = useState('');

  const [patientId, setPatientId] = useState('');
  const [selectedTests, setSelectedTests] = useState<string[]>([]);
  const [testSearch, setTestSearch] = useState('');

  const [newTest, setNewTest] = useState({ categoryId: '', code: '', name: '', sampleType: 'Blood', price: '', parameters: [newParam()] });
  const [newCategory, setNewCategory] = useState({ code: '', name: '' });

  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [printOrder, setPrintOrder] = useState<LabPrintOrder | null>(null);

  const bumpCounts = (oldS: string | null, newS: string) => {
    setCounts((c) => {
      const n = { ...c };
      if (oldS) n[oldS] = Math.max(0, (n[oldS] || 0) - 1);
      n[newS] = (n[newS] || 0) + 1;
      return n;
    });
  };

  const upsertOrder = (d: LabOrder, oldStatus?: string) => {
    setOrders((prev) =>
      prev.map((o) =>
        o.id === d.id
          ? {
              ...o,
              status: d.status,
              items: Array.isArray(d.items)
                ? d.items.map((i) => ({ id: i.id, status: i.status, labTest: { name: i.labTest.name, code: i.labTest.code } }))
                : o.items,
            }
          : o,
      ),
    );
    if (oldStatus && oldStatus !== d.status) bumpCounts(oldStatus, d.status);
  };

  const loadWorklist = async (reset = false) => {
    if (!canOrders) { setLoading(false); return; }
    const skip = reset ? 0 : orders.length;
    const res = await apiFetch<{ orders: SummaryOrder[]; counts: Record<string, number> }>(
      `/laboratory/worklist?take=${PAGE}&skip=${skip}`,
    );
    setOrders((prev) => (reset ? res.orders : [...prev, ...res.orders]));
    setCounts(res.counts);
    setHasMore(res.orders.length === PAGE);
  };

  const loadCatalogue = async () => {
    if (catalogueLoaded) return;
    setLoading(true);
    const [t, c] = await Promise.allSettled([
      apiFetch<LabTest[]>('/laboratory/tests'),
      apiFetch<LabCategory[]>('/laboratory/categories'),
    ]);
    if (t.status === 'fulfilled') setTests(t.value);
    if (c.status === 'fulfilled') {
      setCategories(c.value);
      setNewTest((prev) => (prev.categoryId ? prev : { ...prev, categoryId: c.value[0]?.id || '' }));
    }
    setCatalogueLoaded(true);
    setLoading(false);
  };

  useEffect(() => {
    loadWorklist(true);
  }, []);

  useEffect(() => {
    if ((tab === 'create' || tab === 'catalogue') && !catalogueLoaded) loadCatalogue();
    if (tab === 'reports') loadReports();
  }, [tab, catalogueLoaded]);

  useEffect(() => {
    const allowed: Tab[] = [
      ...(canOrders ? (['orders'] as Tab[]) : []),
      ...(canOrder ? (['create'] as Tab[]) : []),
      ...(canCatalogue ? (['catalogue'] as Tab[]) : []),
      ...(canReports ? (['reports'] as Tab[]) : []),
    ];
    if (allowed.length && !allowed.includes(tab)) setTab(canOrders ? 'orders' : canReports ? 'reports' : 'catalogue');
  }, [canOrder, canOrders, canCatalogue, canReports]);

  const selectedTestObjects = useMemo(() => tests.filter((t) => selectedTests.includes(t.id)), [tests, selectedTests]);
  const totalPrice = selectedTestObjects.reduce((s, t) => s + Number(t.price || 0), 0);
  const filteredTests = useMemo(() => {
    const q = testSearch.trim().toLowerCase();
    const active = tests.filter((t) => t.isActive);
    return q ? active.filter((t) => t.name.toLowerCase().includes(q) || t.code.toLowerCase().includes(q)) : active;
  }, [tests, testSearch]);
  const testsByCategory = useMemo(() => {
    const map = new Map<string, LabTest[]>();
    for (const t of filteredTests) {
      const arr = map.get(t.categoryId) || [];
      arr.push(t);
      map.set(t.categoryId, arr);
    }
    return map;
  }, [filteredTests]);

  const filteredOrders = useMemo(() => {
    if (filter === 'PENDING') return orders.filter((o) => PENDING.includes(o.status));
    if (filter === 'VERIFY') return orders.filter((o) => o.status === 'PENDING_VERIFICATION');
    if (filter === 'DONE') return orders.filter((o) => o.status === 'VERIFIED');
    return orders;
  }, [orders, filter]);

  const toggleTest = (id: string) =>
    setSelectedTests((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null); setMessage(null);
    if (!patientId) return setError('Select a patient');
    if (selectedTests.length === 0) return setError('Select at least one test');
    try {
      const order = await apiFetch<SummaryOrder>('/laboratory/orders', { method: 'POST', body: JSON.stringify({ patientId, testIds: selectedTests }) });
      setSelectedTests([]); setTestSearch('');
      setTab('orders'); setFilter('PENDING');
      setMessage(`${order.orderNumber} created.`);
      await loadWorklist(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to create lab order'); }
  };

  const handleCreateTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/laboratory/tests', {
        method: 'POST',
        body: JSON.stringify({
          categoryId: newTest.categoryId, code: newTest.code, name: newTest.name,
          sampleType: newTest.sampleType, price: Number(newTest.price),
          parameters: newTest.parameters.map((p) => ({ name: p.name, unit: p.unit || undefined, referenceRange: p.referenceRange || undefined })),
        }),
      });
      setNewTest({ categoryId: newTest.categoryId, code: '', name: '', sampleType: 'Blood', price: '', parameters: [newParam()] });
      setCatalogueLoaded(false); await loadCatalogue();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to create test'); }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/laboratory/categories', { method: 'POST', body: JSON.stringify(newCategory) });
      setNewCategory({ code: '', name: '' });
      setCatalogueLoaded(false); await loadCatalogue();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to create category'); }
  };

  const toggleTestActive = async (t: LabTest) => {
    setError(null);
    try {
      await apiFetch(`/laboratory/tests/${t.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: !t.isActive }) });
      setCatalogueLoaded(false); await loadCatalogue();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to update test'); }
  };

  const savePrice = async (id: string) => {
    setError(null); setMessage(null);
    const value = Number(priceValue);
    if (Number.isNaN(value) || value < 0) { setError('Enter a valid price'); return; }
    try {
      await apiFetch(`/laboratory/tests/${id}`, { method: 'PATCH', body: JSON.stringify({ price: value }) });
      setEditingPriceId(null); setMessage('Price updated.');
      setCatalogueLoaded(false); await loadCatalogue();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to update price'); }
  };

  const selectOrder = async (id: string) => {
    setSelectedId(id);
    setEntryLoading(true);
    setError(null);
    try {
      const d = await apiFetch<LabOrder>(`/laboratory/orders/${id}`);
      const values: Record<string, string> = {};
      const notes: Record<string, string> = {};
      for (const item of d.items) {
        const latest = item.results[0];
        notes[item.id] = latest?.technicianNotes || '';
        for (const p of item.labTest.parameters) {
          values[`${item.id}:${p.id}`] = latest?.parameters.find((rp) => rp.labTestParameter.name === p.name)?.value || '';
        }
      }
      setParamValues(values);
      setItemNotes(notes);
      setEntry(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load order');
    } finally {
      setEntryLoading(false);
    }
  };

  const saveEntry = async (mode: 'draft' | 'submit' | 'verify') => {
    if (!entry || saving) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    const oldStatus = entry.status;
    try {
      const items = entry.items.map((item) => ({
        labOrderItemId: item.id,
        technicianNotes: itemNotes[item.id] || undefined,
        parameters: item.labTest.parameters.map((p) => ({ labTestParameterId: p.id, value: paramValues[`${item.id}:${p.id}`] || '' })),
      }));
      const d = await apiFetch<LabOrder>(`/laboratory/orders/${entry.id}/results`, {
        method: 'POST',
        body: JSON.stringify({ submit: mode !== 'draft', verify: mode === 'verify', items }),
      });
      upsertOrder(d, oldStatus);
      setMessage(mode === 'verify' ? 'Results verified and finalized.' : mode === 'submit' ? 'Results submitted for verification.' : 'Draft saved.');
      if (mode === 'verify') {
        setEntry(d); // keep panel open to show Print
      } else {
        setEntry(null);
        setSelectedId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save results');
    } finally {
      setSaving(false);
    }
  };

  const verifyCard = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    if (verifyingId) return;
    setVerifyingId(id);
    setError(null);
    setMessage(null);
    const comments = decision === 'REJECTED' ? window.prompt('Reason for rejection / correction request:') || 'Correction required' : 'Verified';
    const old = orders.find((o) => o.id === id)?.status;
    try {
      const d = await apiFetch<LabOrder>(`/laboratory/orders/${id}/verify`, { method: 'POST', body: JSON.stringify({ decision, comments }) });
      upsertOrder(d, old);
      setMessage(decision === 'APPROVED' ? 'Order verified.' : 'Order rejected.');
      if (selectedId === id) setEntry(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setVerifyingId(null);
    }
  };

  const cancelOrder = async (id: string) => {
    setError(null);
    const old = orders.find((o) => o.id === id)?.status;
    try {
      const d = await apiFetch<LabOrder>(`/laboratory/orders/${id}/cancel`, { method: 'PATCH' });
      upsertOrder(d, old);
      if (selectedId === id) { setEntry(null); setSelectedId(null); }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel order');
    }
  };

  const handlePrint = async (id: string) => {
    setError(null);
    try {
      const d = await apiFetch<LabOrder>(`/laboratory/orders/${id}`);
      setPrintOrder(d as unknown as LabPrintOrder);
      setTimeout(() => window.print(), 60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load report');
    }
  };

  const loadReports = async () => {
    if (!canReports) return;
    setError(null);
    try {
      const qs = `?from=${encodeURIComponent(reportFrom)}&to=${encodeURIComponent(reportTo)}`;
      const [f, pw] = await Promise.all([
        apiFetch<any>(`/laboratory/finance/summary${qs}`),
        apiFetch<any[]>(`/laboratory/finance/patient-wise${qs}`),
      ]);
      setFinance(f);
      setPatientWise(pw);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to load reports'); }
  };

  const downloadCsv = async (kind: string, filename: string) => {
    if (!canReports) return;
    setError(null);
    try {
      const qs = `?from=${encodeURIComponent(reportFrom)}&to=${encodeURIComponent(reportTo)}`;
      const text = await apiFetch<string>(`/laboratory/finance/${kind}.csv${qs}`);
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) { setError(err instanceof Error ? err.message : 'Download failed'); }
  };

  const flagFor = (value: string, p: LabParameter) => {
    const n = Number(value);
    if (value === '' || Number.isNaN(n)) return '';
    if (p.normalMin != null && n < Number(p.normalMin)) return 'LOW';
    if (p.normalMax != null && n > Number(p.normalMax)) return 'HIGH';
    return '';
  };

  const visibleTabs: Array<[Tab, string]> = [
    ...(canOrders ? ([['orders', 'Worklist']] as Array<[Tab, string]>) : []),
    ...(canOrder ? ([['create', 'Create Lab Order']] as Array<[Tab, string]>) : []),
    ...(canCatalogue ? ([['catalogue', 'Test Catalogue & Prices']] as Array<[Tab, string]>) : []),
    ...(canReports ? ([['reports', 'Reports']] as Array<[Tab, string]>) : []),
  ];

  const filterChips: Array<[Filter, string, number]> = [
    ['ALL', 'All', orders.length],
    ['PENDING', 'Not Resulted', counts['ORDERED'] ? (counts['ORDERED'] || 0) + (counts['PROCESSING'] || 0) + (counts['REJECTED'] || 0) : orders.filter((o) => PENDING.includes(o.status)).length],
    ['VERIFY', 'To Verify', counts['PENDING_VERIFICATION'] ?? orders.filter((o) => o.status === 'PENDING_VERIFICATION').length],
    ['DONE', 'Released', counts['VERIFIED'] ?? orders.filter((o) => o.status === 'VERIFIED').length],
  ];

  return (
    <>
      <div className="space-y-4 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Laboratory</h1>
          <p className="text-sm text-slate-500">
            {canReports && !canOrders && !canOrder
              ? 'View reports and set prices for tests'
              : 'Select an order, enter results, verify, and print'}
          </p>
        </div>

        {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}
        {message && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{message}</div>}

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-sm font-semibold flex-wrap">
          {visibleTabs.map(([key, label]) => (
            <button key={key} type="button" onClick={() => setTab(key)} className={`px-3 py-1.5 rounded-md ${tab === key ? 'bg-medical-600 text-white' : 'text-slate-600'}`}>
              {label}
            </button>
          ))}
        </div>

        {tab === 'orders' && (
          <div className="flex flex-col lg:flex-row gap-4">
            {/* QUEUE */}
            <div className="lg:w-80 shrink-0 space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {filterChips.map(([key, label, n]) => (
                  <button key={key} onClick={() => setFilter(key)} className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${filter === key ? 'bg-medical-600 text-white border-medical-600' : 'bg-white text-slate-600'}`}>
                    {label} ({n})
                  </button>
                ))}
              </div>
              <div className="space-y-2 max-h-[70vh] overflow-y-auto pr-1">
                {loading && <div className="p-4 text-center text-sm text-slate-400">Loading...</div>}
                {!loading && filteredOrders.length === 0 && <div className="p-4 text-center text-sm text-slate-400">No orders.</div>}
                {filteredOrders.map((o) => (
                  <button key={o.id} onClick={() => selectOrder(o.id)} className={`w-full text-left bg-white rounded-lg border p-3 shadow-sm ${selectedId === o.id ? 'border-medical-500 ring-1 ring-medical-300' : 'border-slate-200'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-medical-700">{o.orderNumber}</span>
                      <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${o.status === 'VERIFIED' ? 'bg-emerald-50 text-emerald-700' : o.status === 'PENDING_VERIFICATION' ? 'bg-amber-50 text-amber-700' : o.status === 'CANCELLED' ? 'bg-slate-100 text-slate-500' : 'bg-sky-50 text-sky-700'}`}>{o.status}</span>
                    </div>
                    <div className="text-sm font-medium text-slate-800 mt-0.5">{o.patient.firstName} {o.patient.lastName}</div>
                    <div className="text-[11px] text-slate-500">{o.patient.patientCode} • {o.items.length} test(s)</div>
                  </button>
                ))}
                {hasMore && <button onClick={() => loadWorklist(false)} className="w-full py-2 rounded-lg border text-sm font-semibold">Load more</button>}
              </div>
            </div>

            {/* EDITOR */}
            <div className="flex-1 bg-white rounded-xl border border-slate-200 shadow-sm p-4 min-h-[300px]">
              {entryLoading && <div className="p-6 text-center text-sm text-slate-400">Loading order...</div>}
              {!entryLoading && !entry && <div className="p-6 text-center text-sm text-slate-400">Select an order from the worklist to enter results.</div>}
              {!entryLoading && entry && (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2 border-b pb-2">
                    <div>
                      <span className="font-mono text-xs font-bold text-medical-700 mr-2">{entry.orderNumber}</span>
                      <span className="font-semibold text-slate-900">{entry.patient.firstName} {entry.patient.lastName}</span>
                      <span className="text-xs text-slate-500 ml-2">({entry.patient.patientCode})</span>
                      <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-slate-100 text-slate-700">{entry.status}</span>
                    </div>
                    <button onClick={() => { setEntry(null); setSelectedId(null); }} className="text-slate-500 text-sm">Close</button>
                  </div>

                  {entry.status === 'VERIFIED' ? (
                    <div className="space-y-3">
                      <div className="text-sm text-emerald-700 font-semibold">Verified and released.</div>
                      {entry.items.map((item) => (
                        <div key={item.id} className="text-sm">
                          <div className="font-medium">{item.labTest.name} ({item.labTest.code})</div>
                          <div className="text-xs text-slate-600">{item.results[0]?.parameters.map((p) => `${p.labTestParameter.name}: ${p.value}`).join(' • ')}</div>
                        </div>
                      ))}
                      {canCatalogue && <button onClick={() => handlePrint(entry.id)} className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Print Report</button>}
                    </div>
                  ) : (
                    <>
                      <div className="space-y-4">
                        {entry.items.map((item) => (
                          <div key={item.id} className="border border-slate-100 rounded-lg p-3">
                            <div className="font-semibold text-sm flex items-center gap-1.5 mb-2"><FlaskConical className="w-4 h-4 text-medical-600" />{item.labTest.name} ({item.labTest.code})</div>
                            <div className="space-y-2">
                              {item.labTest.parameters.map((p) => {
                                const val = paramValues[`${item.id}:${p.id}`] || '';
                                const flag = flagFor(val, p);
                                return (
                                  <div key={p.id}>
                                    <label className="block text-xs font-medium text-slate-600 mb-0.5">{p.name} ({p.unit || '-'}) • Ref: {p.referenceRange || '-'}</label>
                                    <input value={val} onChange={(e) => setParamValues({ ...paramValues, [`${item.id}:${p.id}`]: e.target.value })} placeholder="Enter result" className={`w-full px-3 py-1.5 rounded-lg border text-sm ${flag === 'HIGH' ? 'border-red-300 bg-red-50' : flag === 'LOW' ? 'border-amber-300 bg-amber-50' : 'border-slate-300'}`} />
                                  </div>
                                );
                              })}
                              <input placeholder="Technician notes (optional)" value={itemNotes[item.id] || ''} onChange={(e) => setItemNotes({ ...itemNotes, [item.id]: e.target.value })} className="w-full px-3 py-1.5 rounded-lg border text-sm" />
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="flex justify-end gap-2 flex-wrap">
                        {canOrder && entry.status === 'ORDERED' && <button disabled={saving} onClick={() => cancelOrder(entry.id)} className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700">Cancel</button>}
                        <button type="button" disabled={saving} onClick={() => saveEntry('draft')} className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700">Save Draft</button>
                        {canEnter && <button type="button" disabled={saving} onClick={() => saveEntry('submit')} className="px-3 py-2 rounded-lg bg-medical-600 text-white text-xs font-semibold">{saving ? 'Saving...' : 'Submit for Verification'}</button>}
                        {canVerify && <button type="button" disabled={saving} onClick={() => saveEntry('verify')} className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold">{saving ? 'Saving...' : 'Save & Verify'}</button>}
                      </div>
                    </>
                  )}
                </div>
              )}
              {/* verify from card when not selected */}
              {!entryLoading && !entry && canVerify && filteredOrders.filter((o) => o.status === 'PENDING_VERIFICATION').length > 0 && (
                <div className="mt-4 pt-3 border-t space-y-2">
                  <div className="text-xs font-semibold text-slate-600 uppercase">Pending Verification</div>
                  {filteredOrders.filter((o) => o.status === 'PENDING_VERIFICATION').map((o) => (
                    <div key={o.id} className="flex items-center justify-between gap-2 text-sm">
                      <span><span className="font-mono text-xs text-medical-700 mr-1">{o.orderNumber}</span>{o.patient.firstName} {o.patient.lastName}</span>
                      <span className="flex gap-1">
                        <button disabled={verifyingId === o.id} onClick={() => verifyCard(o.id, 'REJECTED')} className="px-2 py-1 rounded bg-red-50 text-red-700 text-xs">Reject</button>
                        <button disabled={verifyingId === o.id} onClick={() => verifyCard(o.id, 'APPROVED')} className="px-2 py-1 rounded bg-emerald-600 text-white text-xs font-semibold">{verifyingId === o.id ? '...' : 'Verify'}</button>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'create' && (
          <form onSubmit={handleCreateOrder} className="bg-white rounded-xl border p-5 shadow-sm space-y-4">
            <div className="max-w-md">
              <label className="block text-xs font-semibold text-slate-600 mb-1">Patient *</label>
              <Autocomplete<PatientOption>
                required value={patientId} onChange={setPatientId}
                fetchItems={(q) => apiFetch<PatientOption[]>(`/patients?search=${encodeURIComponent(q)}&limit=20`)}
                getId={(p) => p.id} getLabel={(p) => `${p.firstName} ${p.lastName}`}
                getSubLabel={(p) => `${p.patientCode} • ${p.phone}`} placeholder="Search patient..."
              />
            </div>
            <div>
              <input placeholder="Search tests..." value={testSearch} onChange={(e) => setTestSearch(e.target.value)} className="w-full md:w-96 px-3 py-2 rounded-lg border text-sm mb-3" />
              <div className="space-y-3 max-h-96 overflow-y-auto border border-slate-100 rounded-lg p-3">
                {Array.from(testsByCategory.entries()).map(([catId, arr]) => (
                  <div key={catId}>
                    <div className="text-xs font-bold text-medical-700 uppercase mb-1.5">{categories.find((c) => c.id === catId)?.name || 'Other'}</div>
                    <div className="flex flex-wrap gap-2">
                      {arr.map((t) => (
                        <label key={t.id} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${selectedTests.includes(t.id) ? 'bg-medical-50 border-medical-200' : ''}`}>
                          <input type="checkbox" checked={selectedTests.includes(t.id)} onChange={() => toggleTest(t.id)} />
                          {t.name} ({t.code}) — {Number(t.price) > 0 ? `${currency}${t.price}` : 'Not priced'}
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
                {filteredTests.length === 0 && <div className="text-sm text-slate-400 py-2">No matching tests.</div>}
              </div>
            </div>
            {selectedTests.length > 0 && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="text-sm text-slate-600">{selectedTests.length} test(s) selected</span>
                <span className="font-bold text-slate-900">Total: {currency}{totalPrice.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-end"><button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Create Lab Order</button></div>
          </form>
        )}

        {tab === 'catalogue' && (
          <div className="space-y-6">
            {hasPermission('lab:catalog_write') && (
              <>
                <form onSubmit={handleCreateCategory} className="bg-white rounded-xl border p-5 shadow-sm grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                  <div className="md:col-span-4 font-semibold text-sm text-slate-800">Add Test Category</div>
                  <input required placeholder="Code *" value={newCategory.code} onChange={(e) => setNewCategory({ ...newCategory, code: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
                  <input required placeholder="Name *" value={newCategory.name} onChange={(e) => setNewCategory({ ...newCategory, name: e.target.value })} className="px-3 py-2 rounded-lg border text-sm md:col-span-2" />
                  <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Add Category</button>
                </form>
                <form onSubmit={handleCreateTest} className="bg-white rounded-xl border p-5 shadow-sm space-y-3">
                  <div className="font-semibold text-sm text-slate-800">Add Laboratory Test</div>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <select required value={newTest.categoryId} onChange={(e) => setNewTest({ ...newTest, categoryId: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
                      {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <input required placeholder="Test Code *" value={newTest.code} onChange={(e) => setNewTest({ ...newTest, code: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
                    <input required placeholder="Test Name *" value={newTest.name} onChange={(e) => setNewTest({ ...newTest, name: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
                    <input required type="number" min="0" placeholder="Price *" value={newTest.price} onChange={(e) => setNewTest({ ...newTest, price: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
                    <input required placeholder="Sample Type *" value={newTest.sampleType} onChange={(e) => setNewTest({ ...newTest, sampleType: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
                  </div>
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-600">Parameters</div>
                    {newTest.parameters.map((p, idx) => (
                      <div key={idx} className="grid grid-cols-1 md:grid-cols-4 gap-2">
                        <input required placeholder="Parameter name *" value={p.name} onChange={(e) => setNewTest({ ...newTest, parameters: newTest.parameters.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)) })} className="px-3 py-2 rounded-lg border text-sm" />
                        <input placeholder="Unit" value={p.unit} onChange={(e) => setNewTest({ ...newTest, parameters: newTest.parameters.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x)) })} className="px-3 py-2 rounded-lg border text-sm" />
                        <input placeholder="Reference range" value={p.referenceRange} onChange={(e) => setNewTest({ ...newTest, parameters: newTest.parameters.map((x, i) => (i === idx ? { ...x, referenceRange: e.target.value } : x)) })} className="px-3 py-2 rounded-lg border text-sm" />
                        {newTest.parameters.length > 1 && <button type="button" onClick={() => setNewTest({ ...newTest, parameters: newTest.parameters.filter((_, i) => i !== idx) })} className="text-red-600 text-xs font-medium inline-flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" /> Remove</button>}
                      </div>
                    ))}
                    <button type="button" onClick={() => setNewTest({ ...newTest, parameters: [...newTest.parameters, newParam()] })} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-medical-50 text-medical-700 text-xs font-semibold border border-medical-100"><Plus className="w-3.5 h-3.5" /> Add Parameter</button>
                  </div>
                  <div className="flex justify-end"><button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Save Test</button></div>
                </form>
              </>
            )}
            <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
              <div className="px-5 py-3 border-b bg-slate-50 font-semibold text-sm">Tests ({tests.length})</div>
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                  <tr><th className="px-4 py-2">Code</th><th className="px-4 py-2">Name</th><th className="px-4 py-2">Category</th><th className="px-4 py-2">Parameters</th><th className="px-4 py-2">Price</th><th className="px-4 py-2">Status</th>{hasPermission('lab:catalog_write') && <th className="px-4 py-2 text-right">Action</th>}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tests.map((t) => (
                    <tr key={t.id}>
                      <td className="px-4 py-2 font-mono text-xs">{t.code}</td>
                      <td className="px-4 py-2 font-medium">{t.name}</td>
                      <td className="px-4 py-2 text-xs">{categories.find((c) => c.id === t.categoryId)?.name}</td>
                      <td className="px-4 py-2 text-xs">{t.parameters.map((p) => p.name).join(', ')}</td>
                      <td className="px-4 py-2">
                        {editingPriceId === t.id ? (
                          <div className="flex items-center gap-1">
                            <input autoFocus type="number" min="0" step="0.01" value={priceValue} onChange={(e) => setPriceValue(e.target.value)} className="w-24 px-2 py-1 rounded border text-sm" />
                            <button onClick={() => savePrice(t.id)} className="text-xs font-semibold text-emerald-700">Save</button>
                            <button onClick={() => setEditingPriceId(null)} className="text-xs text-slate-500">Cancel</button>
                          </div>
                        ) : Number(t.price) > 0 ? (
                          <span className="inline-flex items-center gap-2">{currency}{t.price}{hasPermission('lab:catalog_write') && <button onClick={() => { setEditingPriceId(t.id); setPriceValue(String(t.price)); }} className="text-xs font-medium text-medical-700">Edit</button>}</span>
                        ) : (
                          <span className="inline-flex items-center gap-2 text-red-600 text-xs">Not priced{hasPermission('lab:catalog_write') && <button onClick={() => { setEditingPriceId(t.id); setPriceValue(''); }} className="font-medium text-medical-700">Set</button>}</span>
                        )}
                      </td>
                      <td className="px-4 py-2"><span className={`px-2 py-0.5 rounded-full text-xs ${t.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{t.isActive ? 'Active' : 'Inactive'}</span></td>
                      {hasPermission('lab:catalog_write') && <td className="px-4 py-2 text-right"><button onClick={() => toggleTestActive(t)} className="text-xs font-medium text-medical-700">{t.isActive ? 'Deactivate' : 'Activate'}</button></td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'reports' && (
          <div className="space-y-6">
            <div className="bg-white rounded-xl border p-5 shadow-sm flex flex-wrap items-end gap-3">
              <div><label className="block text-xs font-semibold text-slate-600 mb-1">From</label><input type="date" value={reportFrom} onChange={(e) => setReportFrom(e.target.value)} className="px-3 py-2 rounded-lg border text-sm" /></div>
              <div><label className="block text-xs font-semibold text-slate-600 mb-1">To</label><input type="date" value={reportTo} onChange={(e) => setReportTo(e.target.value)} className="px-3 py-2 rounded-lg border text-sm" /></div>
              <button onClick={loadReports} className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Apply</button>
              {(reportFrom || reportTo) && <button onClick={() => { setReportFrom(''); setReportTo(''); }} className="px-3 py-2 text-sm text-slate-500">Clear</button>}
            </div>
            <div className="bg-white rounded-xl border p-4 shadow-sm flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-700 mr-1">Download CSV:</span>
              <button onClick={() => downloadCsv('patient-wise', 'lab_patient_wise.csv')} className="px-3 py-1.5 rounded-lg bg-medical-50 text-medical-700 text-xs font-semibold border border-medical-100">Patient-wise</button>
              <button onClick={() => downloadCsv('orders', 'lab_orders.csv')} className="px-3 py-1.5 rounded-lg bg-medical-50 text-medical-700 text-xs font-semibold border border-medical-100">Orders</button>
              <button onClick={() => downloadCsv('test-wise', 'lab_test_wise.csv')} className="px-3 py-1.5 rounded-lg bg-medical-50 text-medical-700 text-xs font-semibold border border-medical-100">Test-wise</button>
              <button onClick={() => downloadCsv('invoices', 'lab_invoices.csv')} className="px-3 py-1.5 rounded-lg bg-medical-50 text-medical-700 text-xs font-semibold border border-medical-100">Invoices</button>
              <span className="text-xs text-slate-400 ml-1">(uses the date range above; blank = whole)</span>
            </div>
            {finance && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[
                  ['Total Billed', `${currency}${finance.billed}`],
                  ['Total Paid', `${currency}${finance.paid}`],
                  ['Outstanding', `${currency}${finance.outstanding}`],
                  ['Total Orders', finance.totalOrders],
                  ['Completed', finance.completedOrders],
                  ['Pending', finance.pendingOrders],
                  ['Today Revenue', `${currency}${finance.todayRevenue}`],
                  ['Month Revenue', `${currency}${finance.monthRevenue}`],
                ].map(([label, val]) => (
                  <div key={String(label)} className="bg-white rounded-xl border p-4 shadow-sm"><div className="text-xs text-slate-500">{label}</div><div className="text-lg font-bold text-slate-900">{val}</div></div>
                ))}
              </div>
            )}
            <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
              <div className="px-5 py-3 border-b bg-slate-50 font-semibold text-sm">Patient-wise Report ({patientWise.length})</div>
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                  <tr><th className="px-4 py-2">Patient ID</th><th className="px-4 py-2">Name</th><th className="px-4 py-2 text-right">Orders</th><th className="px-4 py-2 text-right">Tests</th><th className="px-4 py-2 text-right">Amount</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {patientWise.map((p) => (
                    <tr key={p.patientId}><td className="px-4 py-2 font-mono text-xs">{p.patientCode}</td><td className="px-4 py-2 font-medium">{p.name}</td><td className="px-4 py-2 text-right">{p.orders}</td><td className="px-4 py-2 text-right">{p.tests}</td><td className="px-4 py-2 text-right font-semibold">{currency}{p.amount.toFixed(2)}</td></tr>
                  ))}
                  {patientWise.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-400">No data for the selected range.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {printOrder && <LabReportPrintSheet hospital={hospital} order={printOrder} />}
    </>
  );
}