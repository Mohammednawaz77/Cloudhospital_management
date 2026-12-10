import React, { useEffect, useMemo, useState } from 'react';
import { FlaskConical, Plus, Trash2, Search, ChevronDown, ChevronUp, FileText, CheckCircle, Clock, XCircle, Download, BarChart2, FileSpreadsheet } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { LabReportPrintSheet, LabPrintOrder } from '../components/LabReportPrintSheet';
import { PromptDialog } from '../components/ui/Dialog';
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

type Section = 'overview' | 'create' | 'enter-results' | 'verify' | 'reports' | 'catalog';
const PAGE = 30;
const newParam = () => ({ name: '', unit: '', referenceRange: '' });
const PENDING_STATUSES = ['ORDERED', 'PROCESSING', 'REJECTED'];

export function LaboratoryPage() {
  const { hasPermission, hospital, user } = useAuth();
  const currency = hospital.currencySymbol || '₹';
  
  const isSuperAdmin = user?.roles?.includes('SUPER_ADMIN');
  
  const canOrder = hasPermission('lab:order_create');
  const canEnter = hasPermission('lab:result_enter');
  const canVerify = hasPermission('lab:result_verify');
  const canCatalogue = hasPermission('lab:catalog_read');
  const canCatalogueWrite = hasPermission('lab:catalog_write');
  const canReports = hasPermission('billing:read');

  const [activeSection, setActiveSection] = useState<Section>('reports');
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategoryFilter, setCatalogCategoryFilter] = useState('');
  const [editingTestId, setEditingTestId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{
    name: string;
    code: string;
    categoryId: string;
    sampleType: string;
    price: string;
    isActive: boolean;
    parameters: Array<{
      id?: string;
      name: string;
      unit: string;
      referenceRange: string;
      normalMin: number | null;
      normalMax: number | null;
      maleMin: number | null;
      maleMax: number | null;
      femaleMin: number | null;
      femaleMax: number | null;
      isQualitative: boolean;
    }>;
  }>({
    name: '',
    code: '',
    categoryId: '',
    sampleType: 'Blood',
    price: '0',
    isActive: true,
    parameters: []
  });
  const [showNewTestModal, setShowNewTestModal] = useState(false);
  const [showNewCategoryModal, setShowNewCategoryModal] = useState(false);
  const [newCategory, setNewCategory] = useState({ code: '', name: '' });

  const [orders, setOrders] = useState<SummaryOrder[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [hasMore, setHasMore] = useState(false);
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

  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [printOrder, setPrintOrder] = useState<LabPrintOrder | null>(null);

  const [expandedOrders, setExpandedOrders] = useState<Set<string>>(new Set());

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
    if (!canEnter && !canVerify) { setLoading(false); return; }
    const skip = reset ? 0 : orders.length;
    try {
      const res = await apiFetch<{ orders: SummaryOrder[]; counts: Record<string, number> }>(
        `/laboratory/worklist?take=${PAGE}&skip=${skip}`,
      );
      setOrders((prev) => (reset ? res.orders : [...prev, ...res.orders]));
      setCounts(res.counts);
      setHasMore(res.orders.length === PAGE);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load worklist');
    } finally {
      setLoading(false);
    }
  };

  const loadCatalogue = async () => {
    if (catalogueLoaded) return;
    setLoading(true);
    try {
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load catalogue');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWorklist(true);
  }, []);

  useEffect(() => {
    if ((activeSection === 'create' || activeSection === 'verify') && !catalogueLoaded) loadCatalogue();
    if (activeSection === 'reports') loadReports();
  }, [activeSection, catalogueLoaded]);

  const selectedTestObjects = useMemo(() => tests.filter((t) => selectedTests.includes(t.id)), [tests, selectedTests]);
  const totalPrice = selectedTestObjects.reduce((s, t) => s + Number(t.price || 0), 0);
  const filteredTests = useMemo(() => {
    const q = testSearch.trim().toLowerCase();
    const active = tests.filter((t) => t.isActive);
    return q ? active.filter((t) => t.name.toLowerCase().includes(q) || t.code.toLowerCase().includes(q)) : active;
  }, [tests, testSearch]);

  const catalogFilteredTests = useMemo(() => {
    let result = tests;
    if (catalogSearch.trim()) {
      const q = catalogSearch.trim().toLowerCase();
      result = result.filter((t) => t.name.toLowerCase().includes(q) || t.code.toLowerCase().includes(q));
    }
    if (catalogCategoryFilter) {
      result = result.filter((t) => t.categoryId === catalogCategoryFilter);
    }
    return result;
  }, [tests, catalogSearch, catalogCategoryFilter]);

  const testsByCategory = useMemo(() => {
    const map = new Map<string, LabTest[]>();
    for (const t of filteredTests) {
      const arr = map.get(t.categoryId) || [];
      arr.push(t);
      map.set(t.categoryId, arr);
    }
    return map;
  }, [filteredTests]);

  const pendingResultsOrders = useMemo(() => orders.filter((o) => PENDING_STATUSES.includes(o.status)), [orders]);
  const pendingVerifyOrders = useMemo(() => orders.filter((o) => o.status === 'PENDING_VERIFICATION'), [orders]);
  const completedOrders = useMemo(() => orders.filter((o) => o.status === 'VERIFIED'), [orders]);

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
      setMessage(`${order.orderNumber} created.`);
      await loadWorklist(true);
      setActiveSection('enter-results');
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

  // ===== CATALOG MANAGEMENT FUNCTIONS =====
  
  const initEditForm = () => {
    setEditForm({
      name: '',
      code: '',
      categoryId: categories[0]?.id || '',
      sampleType: 'Blood',
      price: '0',
      isActive: true,
      parameters: [{
        name: '',
        unit: '',
        referenceRange: '',
        normalMin: null,
        normalMax: null,
        maleMin: null,
        maleMax: null,
        femaleMin: null,
        femaleMax: null,
        isQualitative: false
      }]
    });
  };

  const startEditTest = (t: LabTest) => {
    setEditingTestId(t.id);
    setEditForm({
      name: t.name,
      code: t.code,
      categoryId: t.categoryId,
      sampleType: t.sampleType,
      price: String(t.price),
      isActive: t.isActive,
      parameters: t.parameters.map((p) => ({
        id: p.id,
        name: p.name,
        unit: p.unit || '',
        referenceRange: p.referenceRange || '',
        normalMin: p.normalMin ? Number(p.normalMin) : null,
        normalMax: p.normalMax ? Number(p.normalMax) : null,
        maleMin: p.normalMin && p.name.includes('(Male)') ? Number(p.normalMin) : null,
        maleMax: p.normalMax && p.name.includes('(Male)') ? Number(p.normalMax) : null,
        femaleMin: p.normalMin && p.name.includes('(Female)') ? Number(p.normalMin) : null,
        femaleMax: p.normalMax && p.name.includes('(Female)') ? Number(p.normalMax) : null,
        isQualitative: p.normalMin === null && p.normalMax === null && (p.referenceRange || '').length > 0
      }))
    });
  };

  const cancelEditTest = () => {
    setEditingTestId(null);
    setEditForm({
      name: '', code: '', categoryId: '', sampleType: 'Blood', price: '0', isActive: true, parameters: []
    });
  };

  const updateParameter = (idx: number, updates: any) => {
    setEditForm((prev) => ({
      ...prev,
      parameters: prev.parameters.map((p, i) => i === idx ? { ...p, ...updates } : p)
    }));
  };

  const addParameter = () => {
    setEditForm((prev) => ({
      ...prev,
      parameters: [...prev.parameters, {
        name: '', unit: '', referenceRange: '', normalMin: null, normalMax: null,
        maleMin: null, maleMax: null, femaleMin: null, femaleMax: null, isQualitative: false
      }]
    }));
  };

  const removeParameter = (idx: number) => {
    setEditForm((prev) => ({
      ...prev,
      parameters: prev.parameters.filter((_, i) => i !== idx)
    }));
  };

  const createTest = async () => {
    if (!editForm.name || !editForm.code || !editForm.categoryId) {
      setError('Name, Code, and Category are required');
      return;
    }
    setError(null);
    try {
      const params = editForm.parameters.filter((p) => p.name.trim()).map((p) => ({
        name: p.name,
        unit: p.unit || null,
        referenceRange: p.referenceRange || null,
        normalMin: p.normalMin,
        normalMax: p.normalMax,
        displayOrder: 0
      }));
      await apiFetch('/laboratory/tests', {
        method: 'POST',
        body: JSON.stringify({
          code: editForm.code,
          name: editForm.name,
          categoryId: editForm.categoryId,
          sampleType: editForm.sampleType,
          price: Number(editForm.price),
          isActive: editForm.isActive,
          parameters: params
        })
      });
      setShowNewTestModal(false);
      setMessage('Test created successfully.');
      setCatalogueLoaded(false);
      await loadCatalogue();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create test');
    }
  };

  const saveTest = async (id: string) => {
    if (!editForm.name || !editForm.code || !editForm.categoryId) {
      setError('Name, Code, and Category are required');
      return;
    }
    setError(null);
    try {
      const params = editForm.parameters.filter((p) => p.name.trim()).map((p, idx) => ({
        id: p.id,
        name: p.name,
        unit: p.unit || null,
        referenceRange: p.referenceRange || null,
        normalMin: p.normalMin,
        normalMax: p.normalMax,
        displayOrder: idx
      }));
      await apiFetch(`/laboratory/tests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editForm.name,
          code: editForm.code,
          categoryId: editForm.categoryId,
          sampleType: editForm.sampleType,
          price: Number(editForm.price),
          isActive: editForm.isActive,
          parameters: params
        })
      });
      setEditingTestId(null);
      setMessage('Test updated successfully.');
      setCatalogueLoaded(false);
      await loadCatalogue();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update test');
    }
  };

  const createCategory = async () => {
    if (!newCategory.code || !newCategory.name) {
      setError('Code and Name are required');
      return;
    }
    setError(null);
    try {
      await apiFetch('/laboratory/categories', { method: 'POST', body: JSON.stringify(newCategory) });
      setShowNewCategoryModal(false);
      setMessage('Category created successfully.');
      setCatalogueLoaded(false);
      await loadCatalogue();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create category');
    }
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
        setEntry(d);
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

  const doVerify = async (id: string, decision: 'APPROVED' | 'REJECTED', comments: string) => {
    if (verifyingId) return;
    setVerifyingId(id);
    setError(null);
    setMessage(null);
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

  const verifyCard = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    // Phase 5: rejection reason via dialog (was window.prompt). Submitting
    // empty still defaults to 'Correction required' (prior semantics);
    // cancelling now aborts instead of rejecting with the default.
    if (decision === 'REJECTED') {
      setRejectTargetId(id);
      return;
    }
    await doVerify(id, 'APPROVED', 'Verified');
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

  const toggleExpand = (id: string) => {
    setExpandedOrders((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const SectionIcon = ({ icon: Icon, label, count, active, onClick, color = 'medical' }: { icon: React.ComponentType<{ className?: string }>; label: string; count: number; active?: boolean; onClick: () => void; color?: string }) => (
    <button onClick={onClick} className={`flex items-center gap-2 px-4 py-3 rounded-xl transition-all ${active ? `bg-${color}-600 text-white shadow-lg` : 'bg-white border border-slate-200 hover:border-medical-300 hover:shadow-md'}`}>
      <Icon className="w-5 h-5" />
      <div className="flex flex-col">
        <span className="font-semibold text-sm">{label}</span>
        <span className={`text-xs ${active ? 'opacity-90' : 'text-slate-500'}`}>{count} orders</span>
      </div>
    </button>
  );

  const OrderCard = ({ order, onClick, onAction, actionLabel, ActionIcon, actionColor, showExpand = false, expanded, onExpand }: { order: SummaryOrder; onClick: () => void; onAction?: () => void; actionLabel?: string; ActionIcon?: React.ComponentType<{ className?: string }>; actionColor?: string; showExpand?: boolean; expanded?: boolean; onExpand?: () => void }) => (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden hover:shadow-md transition-shadow">
      <button onClick={onClick} className="w-full p-4 text-left hover:bg-slate-50 transition-colors">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-xs font-bold text-medical-700">{order.orderNumber}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${order.status === 'VERIFIED' ? 'bg-emerald-50 text-emerald-700' : order.status === 'PENDING_VERIFICATION' ? 'bg-amber-50 text-amber-700' : order.status === 'CANCELLED' ? 'bg-slate-100 text-slate-500' : 'bg-sky-50 text-sky-700'}`}>{order.status}</span>
            </div>
            <div className="text-sm font-medium text-slate-800 mt-1 truncate">{order.patient.firstName} {order.patient.lastName}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">{order.patient.patientCode} • {order.items.length} test(s)</div>
            <div className="text-[10px] text-slate-400 mt-0.5">{new Date(order.orderedAt).toLocaleString()}</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {showExpand && <button onClick={(e) => { e.stopPropagation(); onExpand?.(); }} className="p-1 text-slate-400 hover:text-slate-600">{expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}</button>}
            {onAction && ActionIcon && <button onClick={(e) => { e.stopPropagation(); onAction(); }} className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold ${actionColor}`}><ActionIcon className="w-3.5 h-3.5" /> {actionLabel}</button>}
          </div>
        </div>
      </button>
      {expanded && showExpand && (
        <div className="border-t border-slate-100 bg-slate-50 p-3 text-xs text-slate-600">
          <div className="font-semibold text-slate-800 mb-1">Tests:</div>
          <div className="space-y-0.5">
            {order.items.map((item) => (
              <div key={item.id} className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${item.status === 'VERIFIED' ? 'bg-emerald-500' : item.status === 'PENDING_VERIFICATION' ? 'bg-amber-500' : 'bg-sky-500'}`}></span>
                <span>{item.labTest.name} ({item.labTest.code})</span>
                <span className="text-slate-400">— {item.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const showOperationalTabs = canOrder || canEnter || canVerify;
  const showCatalogue = canCatalogueWrite && !isSuperAdmin;

  return (
    <>
      <div className="space-y-6 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Laboratory</h1>
          <p className="text-sm text-slate-500">
            {isSuperAdmin ? 'Lab Overview & Reports' : 'Streamlined workflow: Create Order → Enter Results → Verify → Print Report'}
          </p>
        </div>

        {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}
        {message && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{message}</div>}

        {!isSuperAdmin && showOperationalTabs && (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            {canOrder && <SectionIcon icon={Plus} label="1. Create Lab Order" count={0} active={activeSection === 'create'} onClick={() => setActiveSection('create')} color="medical" />}
            {canEnter && <SectionIcon icon={FlaskConical} label="2. Enter Results" count={pendingResultsOrders.length} active={activeSection === 'enter-results'} onClick={() => setActiveSection('enter-results')} color="sky" />}
            {canVerify && <SectionIcon icon={CheckCircle} label="3. Verify" count={pendingVerifyOrders.length} active={activeSection === 'verify'} onClick={() => setActiveSection('verify')} color="amber" />}
            <SectionIcon icon={FileText} label="4. Print Report" count={completedOrders.length} active={activeSection === 'reports'} onClick={() => setActiveSection('reports')} color="emerald" />
          </div>
        )}

        {isSuperAdmin && (
          <div className="bg-white rounded-xl border p-5 shadow-sm">
            <h2 className="font-semibold text-slate-800 mb-4">Laboratory Overview</h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {([
                ['Total Orders', counts['ORDERED'] + counts['SAMPLE_COLLECTED'] + counts['PROCESSING'] + counts['PENDING_VERIFICATION'] + counts['VERIFIED'] + counts['REJECTED'] + counts['CANCELLED'] || 0, BarChart2, 'medical'],
                ['Pending Results', counts['ORDERED'] + counts['SAMPLE_COLLECTED'] + counts['PROCESSING'] + counts['REJECTED'] || 0, FlaskConical, 'sky'],
                ['Pending Verification', counts['PENDING_VERIFICATION'] || 0, CheckCircle, 'amber'],
                ['Completed (Verified)', counts['VERIFIED'] || 0, FileText, 'emerald'],
              ] as const).map(([label, count, Icon, color]) => (
                <div key={label} className="bg-slate-50 rounded-xl p-4 border border-slate-100">
                  <div className="flex items-center gap-2 mb-1">
                    <Icon className={`w-5 h-5 text-${color}-600`} />
                    <span className="text-sm font-medium text-slate-600">{label}</span>
                  </div>
                  <div className="text-2xl font-bold text-slate-900">{count}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {isSuperAdmin && (
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setActiveSection('overview')}
              className={`px-3 py-1.5 rounded-md ${activeSection === 'overview' ? 'bg-medical-600 text-white' : 'text-slate-600'}`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('catalog')}
              className={`px-3 py-1.5 rounded-md ${activeSection === 'catalog' ? 'bg-medical-600 text-white' : 'text-slate-600'}`}
            >
              Test Catalog
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('reports')}
              className={`px-3 py-1.5 rounded-md ${activeSection === 'reports' ? 'bg-medical-600 text-white' : 'text-slate-600'}`}
            >
              Reports
            </button>
          </div>
        )}

        {!isSuperAdmin && activeSection === 'create' && (
          <div className="space-y-6">
            {canOrder && (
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

            {showCatalogue && (
              <div className="space-y-6">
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
                <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
                  <div className="px-5 py-3 border-b bg-slate-50 font-semibold text-sm">Tests ({tests.length})</div>
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                      <tr><th className="px-4 py-2">Code</th><th className="px-4 py-2">Name</th><th className="px-4 py-2">Category</th><th className="px-4 py-2">Parameters</th><th className="px-4 py-2">Price</th><th className="px-4 py-2">Status</th>{canCatalogueWrite && <th className="px-4 py-2 text-right">Action</th>}</tr>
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
                              <span className="inline-flex items-center gap-2">{currency}{t.price}{canCatalogueWrite && <button onClick={() => { setEditingPriceId(t.id); setPriceValue(String(t.price)); }} className="text-xs font-medium text-medical-700">Edit</button>}</span>
                            ) : (
                              <span className="inline-flex items-center gap-2 text-red-600 text-xs">Not priced{canCatalogueWrite && <button onClick={() => { setEditingPriceId(t.id); setPriceValue(''); }} className="font-medium text-medical-700">Set</button>}</span>
                            )}
                          </td>
                          <td className="px-4 py-2"><span className={`px-2 py-0.5 rounded-full text-xs ${t.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{t.isActive ? 'Active' : 'Inactive'}</span></td>
                          {canCatalogueWrite && <td className="px-4 py-2 text-right"><button onClick={() => toggleTestActive(t)} className="text-xs font-medium text-medical-700">{t.isActive ? 'Deactivate' : 'Activate'}</button></td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {!isSuperAdmin && activeSection === 'enter-results' && (
          <div className="space-y-4">
            {pendingResultsOrders.length === 0 ? (
              <div className="bg-white rounded-xl border p-12 text-center">
                <FlaskConical className="w-12 h-12 text-sky-400 mx-auto mb-3" />
                <p className="text-slate-500">No pending results to enter.</p>
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {pendingResultsOrders.map((o) => (
                  <OrderCard
                    key={o.id}
                    order={o}
                    onClick={() => selectOrder(o.id)}
                    onAction={() => selectOrder(o.id)}
                    actionLabel="Enter"
                    ActionIcon={FlaskConical}
                    actionColor="bg-sky-50 text-sky-700 hover:bg-sky-100"
                    showExpand
                    expanded={expandedOrders.has(o.id)}
                    onExpand={() => toggleExpand(o.id)}
                  />
                ))}
                {hasMore && <button onClick={() => loadWorklist(false)} className="col-span-full py-3 rounded-lg border text-sm font-semibold text-slate-600 hover:bg-slate-50">Load more</button>}
              </div>
            )}

            {!entryLoading && entry && (
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
                <div className="flex items-start justify-between gap-2 border-b pb-3">
                  <div>
                    <span className="font-mono text-xs font-bold text-medical-700 mr-2">{entry.orderNumber}</span>
                    <span className="font-semibold text-slate-900">{entry.patient.firstName} {entry.patient.lastName}</span>
                    <span className="text-xs text-slate-500 ml-2">({entry.patient.patientCode})</span>
                    <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-sky-50 text-sky-700">{entry.status}</span>
                  </div>
                  <button onClick={() => { setEntry(null); setSelectedId(null); }} className="text-slate-500 text-sm">Close</button>
                </div>

                <div className="space-y-4">
                  {entry.items.map((item) => (
                    <div key={item.id} className="border border-slate-100 rounded-lg p-4">
                      <div className="font-semibold text-sm flex items-center gap-1.5 mb-3"><FlaskConical className="w-4 h-4 text-sky-600" />{item.labTest.name} ({item.labTest.code})</div>
                      <div className="space-y-3">
                        {item.labTest.parameters.map((p) => {
                          const val = paramValues[`${item.id}:${p.id}`] || '';
                          const flag = flagFor(val, p);
                          return (
                            <div key={p.id}>
                              <label className="block text-xs font-medium text-slate-600 mb-1">{p.name} ({p.unit || '-'}) • Ref: {p.referenceRange || '-'}</label>
                              <input value={val} onChange={(e) => setParamValues({ ...paramValues, [`${item.id}:${p.id}`]: e.target.value })} placeholder="Enter result" className={`w-full px-3 py-2 rounded-lg border text-sm ${flag === 'HIGH' ? 'border-red-300 bg-red-50' : flag === 'LOW' ? 'border-amber-300 bg-amber-50' : 'border-slate-300'}`} />
                            </div>
                          );
                        })}
                        <input placeholder="Technician notes (optional)" value={itemNotes[item.id] || ''} onChange={(e) => setItemNotes({ ...itemNotes, [item.id]: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex justify-end gap-2 flex-wrap pt-3 border-t">
                  {canOrder && entry.status === 'ORDERED' && <button disabled={saving} onClick={() => cancelOrder(entry.id)} className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700">Cancel</button>}
                  <button type="button" disabled={saving} onClick={() => saveEntry('draft')} className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700">Save Draft</button>
                  {canEnter && <button type="button" disabled={saving} onClick={() => saveEntry('submit')} className="px-4 py-2 rounded-lg bg-sky-600 text-white text-xs font-semibold">{saving ? 'Saving...' : 'Submit for Verification'}</button>}
                  {canVerify && <button type="button" disabled={saving} onClick={() => saveEntry('verify')} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold">{saving ? 'Saving...' : 'Save & Verify'}</button>}
                </div>
              </div>
            )}

            {entryLoading && <div className="p-6 text-center text-sm text-slate-400">Loading order...</div>}
          </div>
        )}

        {!isSuperAdmin && activeSection === 'verify' && (
          <div className="space-y-4">
            {pendingVerifyOrders.length === 0 ? (
              <div className="bg-white rounded-xl border p-12 text-center">
                <CheckCircle className="w-12 h-12 text-amber-400 mx-auto mb-3" />
                <p className="text-slate-500">No orders pending verification.</p>
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {pendingVerifyOrders.map((o) => (
                  <OrderCard
                    key={o.id}
                    order={o}
                    onClick={() => selectOrder(o.id)}
                    onAction={() => verifyCard(o.id, 'APPROVED')}
                    actionLabel="Verify"
                    ActionIcon={CheckCircle}
                    actionColor="bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                    showExpand
                    expanded={expandedOrders.has(o.id)}
                    onExpand={() => toggleExpand(o.id)}
                  />
                ))}
                {hasMore && <button onClick={() => loadWorklist(false)} className="col-span-full py-3 rounded-lg border text-sm font-semibold text-slate-600 hover:bg-slate-50">Load more</button>}
              </div>
            )}

            {!entryLoading && entry && entry.status === 'PENDING_VERIFICATION' && (
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
                <div className="flex items-start justify-between gap-2 border-b pb-3">
                  <div>
                    <span className="font-mono text-xs font-bold text-medical-700 mr-2">{entry.orderNumber}</span>
                    <span className="font-semibold text-slate-900">{entry.patient.firstName} {entry.patient.lastName}</span>
                    <span className="text-xs text-slate-500 ml-2">({entry.patient.patientCode})</span>
                    <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-amber-50 text-amber-700">{entry.status}</span>
                  </div>
                  <button onClick={() => { setEntry(null); setSelectedId(null); }} className="text-slate-500 text-sm">Close</button>
                </div>

                <div className="space-y-4">
                  {entry.items.map((item) => (
                    <div key={item.id} className="border border-slate-100 rounded-lg p-4">
                      <div className="font-semibold text-sm flex items-center gap-1.5 mb-3"><FlaskConical className="w-4 h-4 text-amber-600" />{item.labTest.name} ({item.labTest.code})</div>
                      <div className="space-y-2">
                        {item.results[0]?.parameters.map((p) => (
                          <div key={p.labTestParameter.name} className="flex items-center justify-between py-1">
                            <span className="text-sm text-slate-600">{p.labTestParameter.name}</span>
                            <span className="font-mono text-sm text-slate-900">{p.value} {p.abnormalFlag && <span className={`ml-1 px-1.5 py-0.5 rounded text-xs ${p.abnormalFlag === 'HIGH' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>{p.abnormalFlag}</span>}</span>
                          </div>
                        ))}
                        {item.results[0]?.technicianNotes && (
                          <div className="text-sm text-slate-600 pt-2 border-t"><strong>Notes:</strong> {item.results[0].technicianNotes}</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex justify-end gap-2 flex-wrap pt-3 border-t">
                  <button disabled={verifyingId === entry.id} onClick={() => verifyCard(entry.id, 'REJECTED')} className="px-4 py-2 rounded-lg bg-red-50 text-red-700 text-sm font-semibold">Reject</button>
                  <button disabled={verifyingId === entry.id} onClick={() => verifyCard(entry.id, 'APPROVED')} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold">{verifyingId === entry.id ? 'Verifying...' : 'Approve & Finalize'}</button>
                </div>
              </div>
            )}

            {entryLoading && <div className="p-6 text-center text-sm text-slate-400">Loading order...</div>}
          </div>
        )}

        {activeSection === 'catalog' && (
          <div className="space-y-6">
            <div className="bg-white rounded-xl border p-5 shadow-sm flex flex-col md:flex-row md:items-end md:justify-between gap-4">
              <div className="flex-1">
                <h2 className="font-semibold text-slate-800 mb-3">Test Catalog Management</h2>
                <p className="text-sm text-slate-500">Manage laboratory tests, categories, reference ranges, and pricing. Gender-specific ranges are auto-detected from reference range text.</p>
              </div>
              <div className="flex gap-2">
                <button onClick={() => { setShowNewTestModal(true); initEditForm(); }} className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold flex items-center gap-2"><Plus className="w-4 h-4" /> Add Test</button>
                <button onClick={() => { setNewCategory({ code: '', name: '' }); setShowNewCategoryModal(true); }} className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold flex items-center gap-2"><Plus className="w-4 h-4" /> Add Category</button>
              </div>
            </div>

            <div className="bg-white rounded-xl border shadow-sm">
              <div className="px-5 py-3 border-b bg-slate-50 flex flex-wrap gap-4">
                <input placeholder="Search test code, name..." value={catalogSearch} onChange={(e) => setCatalogSearch(e.target.value)} className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border text-sm" />
                <select value={catalogCategoryFilter} onChange={(e) => setCatalogCategoryFilter(e.target.value)} className="px-3 py-2 rounded-lg border text-sm bg-white min-w-[200px]">
                  <option value="">All Categories</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2">Code</th>
                      <th className="px-4 py-2">Name</th>
                      <th className="px-4 py-2">Category</th>
                      <th className="px-4 py-2">Sample Type</th>
                      <th className="px-4 py-2">Parameters</th>
                      <th className="px-4 py-2">Price</th>
                      <th className="px-4 py-2">Status</th>
                      <th className="px-4 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTests.map((t) => (
                      <tr key={t.id}>
                        <td className="px-4 py-2 font-mono text-xs">{t.code}</td>
                        <td className="px-4 py-2 font-medium">{t.name}</td>
                        <td className="px-4 py-2 text-xs">{categories.find((c) => c.id === t.categoryId)?.name || '—'}</td>
                        <td className="px-4 py-2 text-xs">{t.sampleType}</td>
                        <td className="px-4 py-2 text-xs">{t.parameters.map((p) => p.name).join(', ')}</td>
                        <td className="px-4 py-2">
                          {editingTestId === t.id ? (
                            <input autoFocus type="number" min="0" step="0.01" value={editForm.price} onChange={(e) => setEditForm({ ...editForm, price: e.target.value })} className="w-24 px-2 py-1 rounded border text-sm" />
                          ) : (
                            <span className="inline-flex items-center gap-2">{currency}{Number(t.price).toFixed(2)}<button onClick={() => startEditTest(t)} className="text-xs font-medium text-medical-700">Edit</button></span>
                          )}
                        </td>
                        <td className="px-4 py-2">
                          {editingTestId === t.id ? (
                            <select value={editForm.isActive ? 'true' : 'false'} onChange={(e) => setEditForm({ ...editForm, isActive: e.target.value === 'true' })} className="px-2 py-1 rounded border text-xs">
                              <option value="true">Active</option>
                              <option value="false">Inactive</option>
                            </select>
                          ) : (
                            <span className={`px-2 py-0.5 rounded-full text-xs ${t.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{t.isActive ? 'Active' : 'Inactive'}</span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-right">
                          {editingTestId === t.id ? (
                            <div className="flex items-center justify-end gap-1">
                              <button onClick={() => saveTest(t.id)} className="px-3 py-1.5 rounded text-xs font-semibold bg-emerald-600 text-white">Save</button>
                              <button onClick={() => cancelEditTest()} className="px-3 py-1.5 rounded text-xs font-semibold border border-slate-300 text-slate-700">Cancel</button>
                            </div>
                          ) : (
                            <button onClick={() => startEditTest(t)} className="text-xs font-medium text-medical-700">Edit Details</button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredTests.length === 0 && (
                      <tr><td colSpan={8} className="px-4 py-6 text-center text-slate-400">No tests found.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Edit Test Modal */}
            {editingTestId && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
                <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl max-h-[90vh] overflow-y-auto">
                  <div className="px-6 py-4 border-b bg-slate-50 flex items-center justify-between sticky top-0 bg-white">
                    <h3 className="font-semibold text-slate-800">Edit Test: {editForm.code} — {editForm.name}</h3>
                    <button onClick={cancelEditTest} className="text-slate-500 hover:text-slate-700 text-xl leading-none">&times;</button>
                  </div>
                  <div className="p-6 space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                      <div className="md:col-span-2">
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Test Name *</label>
                        <input value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Test Code *</label>
                        <input value={editForm.code} onChange={(e) => setEditForm({ ...editForm, code: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm font-mono" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Category *</label>
                        <select value={editForm.categoryId} onChange={(e) => setEditForm({ ...editForm, categoryId: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm bg-white">
                          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Sample Type *</label>
                        <input value={editForm.sampleType} onChange={(e) => setEditForm({ ...editForm, sampleType: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Price ({currency}) *</label>
                        <input type="number" min="0" step="0.01" value={editForm.price} onChange={(e) => setEditForm({ ...editForm, price: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm font-semibold" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Status</label>
                        <select value={editForm.isActive ? 'true' : 'false'} onChange={(e) => setEditForm({ ...editForm, isActive: e.target.value === 'true' })} className="w-full px-3 py-2 rounded-lg border text-sm bg-white">
                          <option value="true">Active</option>
                          <option value="false">Inactive</option>
                        </select>
                      </div>
                    </div>

                    <div className="border-t pt-6">
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="font-semibold text-slate-800">Parameters ({editForm.parameters.length})</h4>
                        <button onClick={() => addParameter()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-medical-50 text-medical-700 text-xs font-semibold border border-medical-100"><Plus className="w-3.5 h-3.5" /> Add Parameter</button>
                      </div>

                      {editForm.parameters.map((p, idx) => (
                        <div key={idx} className="space-y-3 p-4 bg-slate-50 rounded-lg border border-slate-100">
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-sm">Parameter #{idx + 1}</span>
                            {editForm.parameters.length > 1 && (
                              <button onClick={() => removeParameter(idx)} className="text-red-600 text-xs font-medium inline-flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" /> Remove</button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Parameter Name *</label>
                              <input value={p.name} onChange={(e) => updateParameter(idx, { ...p, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Unit</label>
                              <input value={p.unit} onChange={(e) => updateParameter(idx, { ...p, unit: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Reference Range (display)</label>
                              <input value={p.referenceRange} onChange={(e) => updateParameter(idx, { ...p, referenceRange: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Qualitative?</label>
                              <select value={p.isQualitative ? 'true' : 'false'} onChange={(e) => updateParameter(idx, { ...p, isQualitative: e.target.value === 'true' })} className="w-full px-3 py-2 rounded-lg border text-sm bg-white">
                                <option value="false">Numeric</option>
                                <option value="true">Qualitative (Neg/Pos/Normal)</option>
                              </select>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                            <div className="md:col-span-2">
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Unisex Range (min - max)</label>
                              <div className="flex items-center gap-2">
                                <input type="number" step="any" placeholder="Min" value={p.normalMin ?? ''} onChange={(e) => updateParameter(idx, { ...p, normalMin: e.target.value ? parseFloat(e.target.value) : null })} className="w-24 px-2 py-1.5 rounded border text-sm" />
                                <span className="text-slate-400">to</span>
                                <input type="number" step="any" placeholder="Max" value={p.normalMax ?? ''} onChange={(e) => updateParameter(idx, { ...p, normalMax: e.target.value ? parseFloat(e.target.value) : null })} className="w-24 px-2 py-1.5 rounded border text-sm" />
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Male Min</label>
                              <input type="number" step="any" placeholder="Min" value={p.maleMin ?? ''} onChange={(e) => updateParameter(idx, { ...p, maleMin: e.target.value ? parseFloat(e.target.value) : null })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Male Max</label>
                              <input type="number" step="any" placeholder="Max" value={p.maleMax ?? ''} onChange={(e) => updateParameter(idx, { ...p, maleMax: e.target.value ? parseFloat(e.target.value) : null })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Female Min</label>
                              <input type="number" step="any" placeholder="Min" value={p.femaleMin ?? ''} onChange={(e) => updateParameter(idx, { ...p, femaleMin: e.target.value ? parseFloat(e.target.value) : null })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Female Max</label>
                              <input type="number" step="any" placeholder="Max" value={p.femaleMax ?? ''} onChange={(e) => updateParameter(idx, { ...p, femaleMax: e.target.value ? parseFloat(e.target.value) : null })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex justify-end gap-3 border-t pt-4">
                      <button onClick={cancelEditTest} className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold">Cancel</button>
                      <button onClick={() => saveTest(editingTestId!)} className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Save Test</button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* New Test Modal */}
            {showNewTestModal && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
                <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl max-h-[90vh] overflow-y-auto">
                  <div className="px-6 py-4 border-b bg-slate-50 flex items-center justify-between sticky top-0 bg-white">
                    <h3 className="font-semibold text-slate-800">Add New Test</h3>
                    <button onClick={() => setShowNewTestModal(false)} className="text-slate-500 hover:text-slate-700 text-xl leading-none">&times;</button>
                  </div>
                  <div className="p-6 space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                      <div className="md:col-span-2">
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Test Name *</label>
                        <input value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Test Code *</label>
                        <input value={editForm.code} onChange={(e) => setEditForm({ ...editForm, code: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm font-mono" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Category *</label>
                        <select value={editForm.categoryId} onChange={(e) => setEditForm({ ...editForm, categoryId: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm bg-white">
                          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Sample Type *</label>
                        <input value={editForm.sampleType} onChange={(e) => setEditForm({ ...editForm, sampleType: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Price ({currency}) *</label>
                        <input type="number" min="0" step="0.01" value={editForm.price} onChange={(e) => setEditForm({ ...editForm, price: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm font-semibold" />
                      </div>
                    </div>

                    <div className="border-t pt-6">
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="font-semibold text-slate-800">Parameters ({editForm.parameters.length})</h4>
                        <button onClick={addParameter} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-medical-50 text-medical-700 text-xs font-semibold border border-medical-100"><Plus className="w-3.5 h-3.5" /> Add Parameter</button>
                      </div>

                      {editForm.parameters.map((p, idx) => (
                        <div key={idx} className="space-y-3 p-4 bg-slate-50 rounded-lg border border-slate-100">
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-sm">Parameter #{idx + 1}</span>
                            {editForm.parameters.length > 1 && (
                              <button onClick={() => removeParameter(idx)} className="text-red-600 text-xs font-medium inline-flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" /> Remove</button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Parameter Name *</label>
                              <input value={p.name} onChange={(e) => updateParameter(idx, { ...p, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Unit</label>
                              <input value={p.unit} onChange={(e) => updateParameter(idx, { ...p, unit: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Reference Range (display)</label>
                              <input value={p.referenceRange} onChange={(e) => updateParameter(idx, { ...p, referenceRange: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Qualitative?</label>
                              <select value={p.isQualitative ? 'true' : 'false'} onChange={(e) => updateParameter(idx, { ...p, isQualitative: e.target.value === 'true' })} className="w-full px-3 py-2 rounded-lg border text-sm bg-white">
                                <option value="false">Numeric</option>
                                <option value="true">Qualitative (Neg/Pos/Normal)</option>
                              </select>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                            <div className="md:col-span-2">
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Unisex Range (min - max)</label>
                              <div className="flex items-center gap-2">
                                <input type="number" step="any" placeholder="Min" value={p.normalMin ?? ''} onChange={(e) => updateParameter(idx, { ...p, normalMin: e.target.value ? parseFloat(e.target.value) : null })} className="w-24 px-2 py-1.5 rounded border text-sm" />
                                <span className="text-slate-400">to</span>
                                <input type="number" step="any" placeholder="Max" value={p.normalMax ?? ''} onChange={(e) => updateParameter(idx, { ...p, normalMax: e.target.value ? parseFloat(e.target.value) : null })} className="w-24 px-2 py-1.5 rounded border text-sm" />
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Male Min</label>
                              <input type="number" step="any" placeholder="Min" value={p.maleMin ?? ''} onChange={(e) => updateParameter(idx, { ...p, maleMin: e.target.value ? parseFloat(e.target.value) : null })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Male Max</label>
                              <input type="number" step="any" placeholder="Max" value={p.maleMax ?? ''} onChange={(e) => updateParameter(idx, { ...p, maleMax: e.target.value ? parseFloat(e.target.value) : null })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Female Min</label>
                              <input type="number" step="any" placeholder="Min" value={p.femaleMin ?? ''} onChange={(e) => updateParameter(idx, { ...p, femaleMin: e.target.value ? parseFloat(e.target.value) : null })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 mb-1">Female Max</label>
                              <input type="number" step="any" placeholder="Max" value={p.femaleMax ?? ''} onChange={(e) => updateParameter(idx, { ...p, femaleMax: e.target.value ? parseFloat(e.target.value) : null })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex justify-end gap-3 border-t pt-4">
                      <button onClick={() => setShowNewTestModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold">Cancel</button>
                      <button onClick={createTest} className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Create Test</button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* New Category Modal */}
            {showNewCategoryModal && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
                <div className="bg-white rounded-xl shadow-xl w-full max-w-md">
                  <div className="px-6 py-4 border-b bg-slate-50 flex items-center justify-between">
                    <h3 className="font-semibold text-slate-800">Add Category</h3>
                    <button onClick={() => setShowNewCategoryModal(false)} className="text-slate-500 hover:text-slate-700 text-xl leading-none">&times;</button>
                  </div>
                  <div className="p-6 space-y-4">
                    <input placeholder="Code *" value={newCategory.code} onChange={(e) => setNewCategory({ ...newCategory, code: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm font-mono" />
                    <input placeholder="Name *" value={newCategory.name} onChange={(e) => setNewCategory({ ...newCategory, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                    <div className="flex justify-end gap-2">
                      <button onClick={() => setShowNewCategoryModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold">Cancel</button>
                      <button onClick={createCategory} className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Create</button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {activeSection === 'reports' && (
          <div className="space-y-6">
            <div className="bg-white rounded-xl border p-5 shadow-sm flex flex-wrap items-end gap-3">
              <div><label className="block text-xs font-semibold text-slate-600 mb-1">From</label><input type="date" value={reportFrom} onChange={(e) => setReportFrom(e.target.value)} className="px-3 py-2 rounded-lg border text-sm" /></div>
              <div><label className="block text-xs font-semibold text-slate-600 mb-1">To</label><input type="date" value={reportTo} onChange={(e) => setReportTo(e.target.value)} className="px-3 py-2 rounded-lg border text-sm" /></div>
              <button onClick={loadReports} className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Apply</button>
              {(reportFrom || reportTo) && <button onClick={() => { setReportFrom(''); setReportTo(''); }} className="px-3 py-2 text-sm text-slate-500">Clear</button>}
            </div>

            <div className="bg-white rounded-xl border p-4 shadow-sm flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-700 mr-1">Download CSV:</span>
              <button onClick={() => downloadCsv('patient-wise', 'lab_patient_wise.csv')} className="px-3 py-1.5 rounded-lg bg-medical-50 text-medical-700 text-xs font-semibold border border-medical-100 flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> Patient-wise</button>
              <button onClick={() => downloadCsv('orders', 'lab_orders.csv')} className="px-3 py-1.5 rounded-lg bg-medical-50 text-medical-700 text-xs font-semibold border border-medical-100 flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> Orders</button>
              <button onClick={() => downloadCsv('test-wise', 'lab_test_wise.csv')} className="px-3 py-1.5 rounded-lg bg-medical-50 text-medical-700 text-xs font-semibold border border-medical-100 flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> Test-wise</button>
              <button onClick={() => downloadCsv('invoices', 'lab_invoices.csv')} className="px-3 py-1.5 rounded-lg bg-medical-50 text-medical-700 text-xs font-semibold border border-medical-100 flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> Invoices</button>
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

            {!isSuperAdmin && completedOrders.length > 0 && (
              <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
                <div className="px-5 py-3 border-b bg-slate-50 font-semibold text-sm">Verified Reports (Click to Print)</div>
                <div className="divide-y divide-slate-100">
                  {completedOrders.slice(0, 20).map((o) => (
                    <button key={o.id} onClick={() => handlePrint(o.id)} className="w-full px-5 py-3 text-left hover:bg-slate-50 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <FileText className="w-5 h-5 text-emerald-600" />
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-medical-700">{o.orderNumber}</span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-50 text-emerald-700">VERIFIED</span>
                          </div>
                          <div className="text-sm font-medium text-slate-800">{o.patient.firstName} {o.patient.lastName}</div>
                          <div className="text-[11px] text-slate-500">{o.patient.patientCode} • {o.items.length} test(s) • {new Date(o.orderedAt).toLocaleDateString()}</div>
                        </div>
                      </div>
                      <span className="text-xs text-slate-400">Print</span>
                    </button>
                  ))}
                  {completedOrders.length > 20 && <div className="px-5 py-3 text-center text-xs text-slate-500">Showing 20 of {completedOrders.length} verified orders. Use date filter in Reports for more.</div>}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <PromptDialog
        open={rejectTargetId !== null}
        onOpenChange={(o) => {
          if (!o) setRejectTargetId(null);
        }}
        title="Reject lab order"
        description="The ordering doctor will see this reason and a correction will be requested."
        label="Reason for rejection / correction request"
        multiline
        required={false}
        placeholder="Correction required"
        confirmLabel="Reject order"
        busy={verifyingId !== null}
        onSubmit={(comments) => {
          const id = rejectTargetId;
          setRejectTargetId(null);
          if (id) void doVerify(id, 'REJECTED', comments || 'Correction required');
        }}
      />

      {printOrder && <LabReportPrintSheet hospital={hospital} order={printOrder} />}
    </>
  );
}