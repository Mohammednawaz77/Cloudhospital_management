import React, { useEffect, useMemo, useState } from 'react';
import { FlaskConical, Plus, Trash2, Search, ChevronDown, ChevronUp, FileText, CheckCircle, Clock, XCircle, Download, BarChart2, FileSpreadsheet, Printer, UserPlus, Wallet, Banknote, CreditCard } from 'lucide-react';
import { apiFetch, apiUrl } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { LabReportPrintSheet, LabPrintOrder } from '../components/LabReportPrintSheet';
import { LabBillPrintSheet, LabBillOrder } from '../components/LabBillPrintSheet';
import { ConfirmDialog, Dialog, PromptDialog } from '../components/ui/Dialog';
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
  patient: { firstName: string; lastName: string; patientCode: string; gender?: string; ageYears?: number | null; phone?: string; address?: string | null };
  items: LabOrderItem[];
}

interface SummaryOrder {
  id: string;
  orderNumber: string;
  status: string;
  orderedAt: string;
  patient: { id: string; patientCode: string; firstName: string; lastName: string; phone?: string; address?: string | null };
  items: Array<{ id: string; status: string; labTest: { name: string; code: string } }>;
}

interface PatientOption {
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string;
  phone: string;
}

type Section = 'overview' | 'worklist' | 'create' | 'enter-results' | 'verify' | 'reports' | 'collections' | 'catalog';
const PAGE = 30;
const newParam = () => ({ name: '', unit: '', referenceRange: '' });
const PENDING_STATUSES = ['ORDERED', 'PROCESSING', 'REJECTED'];

interface CollectionsLedgerRow {
  id: string;
  kind: 'PAYMENT' | 'REFUND';
  date: string;
  receiptNumber: string;
  invoiceNumber: string;
  patientCode: string;
  patientName: string;
  phone: string;
  isWalkIn: boolean;
  methodCode: string;
  methodName: string;
  amount: number;
  referenceNo: string;
  receivedByName: string;
}

interface CollectionsReport {
  from: string | null;
  to: string | null;
  totals: {
    billed: number;
    outstanding: number;
    grossCollected: number;
    cash: number;
    upi: number;
    other: number;
    refunds: number;
    netCollected: number;
  };
  byMethod: Array<{ code: string; name: string; amount: number; count: number }>;
  payments: CollectionsLedgerRow[];
  refunds: CollectionsLedgerRow[];
  ledger: CollectionsLedgerRow[];
}

function localDateInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function isWalkInPatient(patient?: { address?: string | null } | null): boolean {
  return Boolean(patient?.address?.startsWith('WALKIN_LAB'));
}

function statusPill(status: string): string {
  switch (status) {
    case 'VERIFIED':
      return 'bg-emerald-50 text-emerald-700 ring-emerald-600/20';
    case 'PENDING_VERIFICATION':
      return 'bg-amber-50 text-amber-700 ring-amber-600/20';
    case 'REJECTED':
    case 'CANCELLED':
      return 'bg-red-50 text-red-700 ring-red-600/20';
    case 'SAMPLE_COLLECTED':
    case 'PROCESSING':
      return 'bg-sky-50 text-sky-700 ring-sky-600/20';
    default:
      return 'bg-slate-100 text-slate-600 ring-slate-500/20';
  }
}

export function LaboratoryPage() {
  const { hasPermission, hospital, user } = useAuth();
  const currency = hospital.currencySymbol || '₹';
  
  const isSuperAdmin = user?.roles?.includes('SUPER_ADMIN') ?? false;
  const isLabAdmin = user?.roles?.includes('LAB_ADMIN') ?? false;
  
  const canOrder = hasPermission('lab:order_create');
  const canEnter = hasPermission('lab:result_enter');
  const canVerify = hasPermission('lab:result_verify');
  const canCatalogue = hasPermission('lab:catalog_read');
  const canCatalogueWrite = hasPermission('lab:catalog_write');
  const canReports = hasPermission('billing:read');
  const canCollections = isSuperAdmin || isLabAdmin || canReports;

  const [activeSection, setActiveSection] = useState<Section>(isSuperAdmin ? 'overview' : canEnter || canVerify ? 'worklist' : 'create');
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
  const [orderMode, setOrderMode] = useState<'registered' | 'walkin'>('registered');
  const [walkIn, setWalkIn] = useState({ firstName: '', lastName: '', ageYears: '', gender: 'Male', phone: '', address: '' });
  const [orderPriority, setOrderPriority] = useState('ROUTINE');
  const [walkInPaymentMode, setWalkInPaymentMode] = useState<'PAY_LATER' | 'CASH' | 'UPI'>('PAY_LATER');
  const [walkInPaymentAmount, setWalkInPaymentAmount] = useState('');
  const [walkInPaymentRef, setWalkInPaymentRef] = useState('');
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [entryOpen, setEntryOpen] = useState(false);
  const [entryMode, setEntryMode] = useState<'enter' | 'verify'>('enter');
  const [entrySnapshot, setEntrySnapshot] = useState('');
  const [showDiscardEntry, setShowDiscardEntry] = useState(false);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);
  const [customInvoiceOrderId, setCustomInvoiceOrderId] = useState<string | null>(null);
  const [customInvoiceItems, setCustomInvoiceItems] = useState<Array<{ labOrderItemId: string; testName: string; customPrice: number }>>([]);
  const [customInvoiceDiscount, setCustomInvoiceDiscount] = useState(0);
  const [customInvoiceTaxPercent, setCustomInvoiceTaxPercent] = useState(0);
  const [worklistSearch, setWorklistSearch] = useState('');
  const [worklistStatus, setWorklistStatus] = useState('');
  const [expandedCatalogParams, setExpandedCatalogParams] = useState<Record<string, boolean>>({});
  const [reportsLoadedKey, setReportsLoadedKey] = useState('');
  const [collectionsFrom, setCollectionsFrom] = useState(() => localDateInput(new Date()));
  const [collectionsTo, setCollectionsTo] = useState(() => localDateInput(new Date()));
  const [collections, setCollections] = useState<CollectionsReport | null>(null);
  const [collectionsLoading, setCollectionsLoading] = useState(false);
  const [collectionsLoadedKey, setCollectionsLoadedKey] = useState('');
  const [newCategory, setNewCategory] = useState({ code: '', name: '' });

  const [orders, setOrders] = useState<SummaryOrder[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [hasMore, setHasMore] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [tests, setTests] = useState<LabTest[]>([]);
  const [categories, setCategories] = useState<LabCategory[]>([]);
  const [doctors, setDoctors] = useState<Array<{ id: string; name: string; specialization: string }>>([]);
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
  const [selectedDoctorId, setSelectedDoctorId] = useState('');
  const [selectedTests, setSelectedTests] = useState<string[]>([]);
  const [testSearch, setTestSearch] = useState('');
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());
  const [walkInTestPrices, setWalkInTestPrices] = useState<Record<string, number>>({});

  const [newTest, setNewTest] = useState({ categoryId: '', code: '', name: '', sampleType: 'Blood', price: '', parameters: [newParam()] });

  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [printOrder, setPrintOrder] = useState<LabPrintOrder | null>(null);
  const [printBillOrder, setPrintBillOrder] = useState<LabBillOrder | null>(null);

  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [paymentOrderId, setPaymentOrderId] = useState<string | null>(null);
  const [paymentMethods, setPaymentMethods] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [recordingPayment, setRecordingPayment] = useState(false);
  const [paymentOrderTotal, setPaymentOrderTotal] = useState(0);
  const [printReceiptOrderId, setPrintReceiptOrderId] = useState<string | null>(null);
  const [paymentReceipt, setPaymentReceipt] = useState<{ receiptNumber: string; amount: number; methodName: string; referenceNo: string | null; receivedByName: string } | null>(null);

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
    if (!canEnter && !canVerify) return;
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
    }
  };

  const loadCatalogue = async () => {
    if (catalogueLoaded) return;
    try {
      const [t, c, d] = await Promise.allSettled([
        apiFetch<LabTest[]>('/laboratory/tests'),
        apiFetch<LabCategory[]>('/laboratory/categories'),
        apiFetch<any[]>('/doctors'),
      ]);
      if (t.status === 'fulfilled') setTests(t.value);
      if (c.status === 'fulfilled') {
        setCategories(c.value);
        setNewTest((prev) => (prev.categoryId ? prev : { ...prev, categoryId: c.value[0]?.id || '' }));
      }
      if (d.status === 'fulfilled') {
        setDoctors(
          d.value.map((doc: any) => ({
            id: doc.id,
            name: `${doc.staff?.firstName ?? ''} ${doc.staff?.lastName ?? ''}`.trim() || doc.name || 'Doctor',
            specialization: doc.specialization,
          })),
        );
      }
      setCatalogueLoaded(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load catalogue');
    }
  };

  useEffect(() => {
    loadWorklist(true);
  }, []);

  useEffect(() => {
    if ((activeSection === 'create' || activeSection === 'verify' || activeSection === 'catalog' || activeSection === 'worklist') && !catalogueLoaded) loadCatalogue();
    if (activeSection === 'reports') {
      const key = `${reportFrom}|${reportTo}`;
      if (key !== reportsLoadedKey) loadReports();
    }
    if (activeSection === 'collections' && canCollections) {
      const key = `${collectionsFrom}|${collectionsTo}`;
      if (key !== collectionsLoadedKey) loadCollections();
    }
  }, [activeSection, catalogueLoaded, reportFrom, reportTo, reportsLoadedKey, collectionsFrom, collectionsTo, collectionsLoadedKey, canCollections]);

  const selectedTestObjects = useMemo(() => tests.filter((t) => selectedTests.includes(t.id)), [tests, selectedTests]);
  const totalPrice = useMemo(() => {
    if (orderMode === 'walkin') {
      return selectedTestObjects.reduce((s, t) => s + (walkInTestPrices[t.id] ?? Number(t.price || 0)), 0);
    }
    return selectedTestObjects.reduce((s, t) => s + Number(t.price || 0), 0);
  }, [selectedTestObjects, orderMode, walkInTestPrices]);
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
    const categoryName = (id: string) => categories.find((c) => c.id === id)?.name || '';
    return [...result].sort((a, b) => categoryName(a.categoryId).localeCompare(categoryName(b.categoryId)) || a.name.localeCompare(b.name));
  }, [tests, catalogSearch, catalogCategoryFilter, categories]);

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
    if (creatingOrder) return;
    setError(null); setMessage(null);
    if (selectedTests.length === 0) return setError('Select at least one test');
    setCreatingOrder(true);
    try {
      if (orderMode === 'walkin') {
        if (!walkIn.firstName.trim() || !walkIn.lastName.trim()) return setError('Enter walk-in customer first and last name');
        if (!/^[+\d][\d\s-]{4,19}$/.test(walkIn.phone.trim())) return setError('Enter a valid mobile number for the walk-in customer');
        const amount = walkInPaymentAmount.trim() ? Number(walkInPaymentAmount) : undefined;
        if (amount !== undefined && (Number.isNaN(amount) || amount <= 0)) return setError('Enter a valid payment amount');
        if (amount !== undefined && amount > totalPrice) return setError('Payment amount cannot exceed the lab bill amount');
        const testPrices = selectedTests.map((id) => walkInTestPrices[id] ?? Number(tests.find((t) => t.id === id)?.price || 0));
        const res = await apiFetch<{ order: SummaryOrder; invoice?: { invoiceNumber: string; status: string }; payment?: { receiptNumber: string } | null }>('/laboratory/walk-in-orders', {
          method: 'POST',
          body: JSON.stringify({
            firstName: walkIn.firstName.trim(),
            lastName: walkIn.lastName.trim(),
            ageYears: walkIn.ageYears ? Number(walkIn.ageYears) : undefined,
            gender: walkIn.gender,
            phone: walkIn.phone.trim(),
            address: walkIn.address.trim() || undefined,
            priority: orderPriority,
            testIds: selectedTests,
            testPrices,
            paymentMethodCode: walkInPaymentMode === 'PAY_LATER' ? null : walkInPaymentMode,
            paymentAmount: amount,
            referenceNo: walkInPaymentRef.trim() || undefined,
          }),
        });
        setMessage(
          res.payment
            ? `${res.order.orderNumber} walk-in order created. Receipt ${res.payment.receiptNumber}.`
            : `${res.order.orderNumber} walk-in order created${res.invoice ? ` • Invoice ${res.invoice.invoiceNumber}` : ''}.`,
        );
        setWalkIn({ firstName: '', lastName: '', ageYears: '', gender: 'Male', phone: '', address: '' });
        setWalkInPaymentAmount('');
        setWalkInPaymentRef('');
        setWalkInPaymentMode('PAY_LATER');
        setWalkInTestPrices({});
      } else {
        if (!patientId) return setError('Select a patient');
        const order = await apiFetch<SummaryOrder>('/laboratory/orders', {
          method: 'POST',
          body: JSON.stringify({ patientId, doctorId: selectedDoctorId || undefined, priority: orderPriority, testIds: selectedTests }),
        });
        setMessage(`${order.orderNumber} created.`);
        setPatientId('');
        setSelectedDoctorId('');
        if (canEnter) {
          setPaymentOrderId(order.id);
          void openEntry(order.id, 'enter');
        }
      }
      setSelectedTests([]); setTestSearch('');
      await loadWorklist(true);
      setActiveSection(canEnter ? 'enter-results' : 'worklist');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create lab order');
    } finally {
      setCreatingOrder(false);
    }
  };

  const loadPaymentMethods = async () => {
    try {
      const methods = await apiFetch<Array<{ id: string; code: string; name: string }>>('/billing/payment-methods');
      setPaymentMethods(methods);
      if (methods.length > 0) setPaymentMethodId(methods[0].id);
    } catch {
      setPaymentMethods([]);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentOrderId || recordingPayment) return;
    setError(null);
    setRecordingPayment(true);
    try {
      const amount = Number(paymentAmount);
      if (Number.isNaN(amount) || amount <= 0) return setError('Enter a valid payment amount');
      const paymentResult = await apiFetch<{ receiptNumber: string; amount: number; paymentMethod: { name: string }; referenceNo: string | null; receivedBy: { firstName: string; lastName: string } }>(`/laboratory/orders/${paymentOrderId}/payment`, {
        method: 'POST',
        body: JSON.stringify({
          paymentMethodId,
          amount,
          referenceNo: paymentReference.trim() || undefined,
          notes: paymentNotes.trim() || undefined,
        }),
      });
      setMessage('Payment recorded.');
      setPaymentReceipt({
        receiptNumber: paymentResult.receiptNumber,
        amount: paymentResult.amount,
        methodName: paymentResult.paymentMethod.name,
        referenceNo: paymentResult.referenceNo,
        receivedByName: `${paymentResult.receivedBy.firstName} ${paymentResult.receivedBy.lastName}`,
      });
      setPaymentDialogOpen(false);
      setPrintReceiptOrderId(paymentOrderId);
      setPaymentOrderId(null);
      setPaymentMethodId('');
      setPaymentAmount('');
      setPaymentReference('');
      setPaymentNotes('');
      setPaymentOrderTotal(0);
      await loadWorklist(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record payment');
    } finally {
      setRecordingPayment(false);
    }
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
      setEntrySnapshot(JSON.stringify({ values, notes }));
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
          const total = d.items.reduce((sum, item) => sum + Number(item.price || 0), 0);
          setPaymentOrderTotal(total);
          setEntry(null);
          setSelectedId(null);
          setEntryOpen(false);
          setPaymentReceipt(null);
          loadPaymentMethods();
          setPaymentDialogOpen(true);
        } else if (mode === 'submit') {
          const total = d.items.reduce((sum, item) => sum + Number(item.price || 0), 0);
          setPaymentOrderTotal(total);
          setEntry(null);
          setSelectedId(null);
          setEntryOpen(false);
          setPaymentReceipt(null);
          loadPaymentMethods();
          setPaymentDialogOpen(true);
        } else {
        setEntry(null);
        setSelectedId(null);
        setEntryOpen(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save results');
    } finally {
      setSaving(false);
    }
  };

  const openEntry = (id: string, mode: 'enter' | 'verify') => {
    setEntryMode(mode);
    setEntryOpen(true);
    void selectOrder(id);
  };

  const entryIsDirty = () =>
    Boolean(entrySnapshot) && JSON.stringify({ values: paramValues, notes: itemNotes }) !== entrySnapshot;

  const requestCloseEntry = () => {
    if (saving) return;
    if (entryMode === 'enter' && entryIsDirty()) {
      setShowDiscardEntry(true);
      return;
    }
    setEntryOpen(false);
    setEntry(null);
    setSelectedId(null);
  };

  const handleResultKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const fields = Array.from(document.querySelectorAll<HTMLInputElement>('[data-result-input]'));
    const idx = fields.indexOf(e.currentTarget as HTMLInputElement);
    const next = fields[idx + 1];
    if (next) {
      next.focus();
      next.select();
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
      if (selectedId === id) {
        setEntry(d);
        setEntrySnapshot(JSON.stringify({ values: paramValues, notes: itemNotes }));
      }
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
      if (selectedId === id) { setEntry(null); setSelectedId(null); setEntryOpen(false); }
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

  const handlePrintBill = async (id: string) => {
    setError(null);
    try {
      const d = await apiFetch<LabOrder>(`/laboratory/orders/${id}`);
      setPrintBillOrder(d as unknown as LabBillOrder);
      setTimeout(() => window.print(), 60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load bill');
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
      setReportsLoadedKey(`${reportFrom}|${reportTo}`);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to load reports'); }
  };

  const downloadPdf = async (id: string, orderNumber?: string) => {
    if (downloadingPdfId) return;
    setDownloadingPdfId(id);
    setError(null);
    try {
      const res = await fetch(apiUrl(`/laboratory/orders/${id}/report.pdf`), { credentials: 'include' });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let message = 'PDF download failed';
        try {
          const parsed = JSON.parse(text);
          if (parsed?.message) message = Array.isArray(parsed.message) ? parsed.message.join(', ') : parsed.message;
        } catch {
          if (text) message = text;
        }
        throw new Error(message);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${orderNumber || 'lab-report'}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF download failed');
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const openCustomInvoiceModal = async (orderId: string) => {
    setError(null);
    try {
      const order = await apiFetch<LabOrder>(`/laboratory/orders/${orderId}`);
      setCustomInvoiceOrderId(orderId);
      setCustomInvoiceItems(
        order.items.map((item) => ({
          labOrderItemId: item.id,
          testName: item.labTest.name,
          customPrice: Number(item.price),
        })),
      );
      setCustomInvoiceDiscount(0);
      setCustomInvoiceTaxPercent(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load order for invoice');
    }
  };

  const closeCustomInvoiceModal = () => {
    setCustomInvoiceOrderId(null);
    setCustomInvoiceItems([]);
    setCustomInvoiceDiscount(0);
    setCustomInvoiceTaxPercent(0);
    setError(null);
  };

  const handleCreateCustomInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customInvoiceOrderId) return;
    setError(null);
    setMessage(null);
    try {
      const items = customInvoiceItems.map((item) => ({
        labOrderItemId: item.labOrderItemId,
        customPrice: item.customPrice,
      }));
      await apiFetch(`/laboratory/orders/${customInvoiceOrderId}/invoice/custom`, {
        method: 'POST',
        body: JSON.stringify({ items, discount: customInvoiceDiscount, taxPercent: customInvoiceTaxPercent }),
      });
      setMessage('Custom invoice created successfully.');
      closeCustomInvoiceModal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create custom invoice');
    }
  };

  const loadCollections = async () => {
    if (!canCollections) return;
    setCollectionsLoading(true);
    setError(null);
    try {
      const qs = `?from=${encodeURIComponent(collectionsFrom)}&to=${encodeURIComponent(collectionsTo)}`;
      const data = await apiFetch<CollectionsReport>(`/laboratory/finance/collections${qs}`);
      setCollections(data);
      setCollectionsLoadedKey(`${collectionsFrom}|${collectionsTo}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load collections');
    } finally {
      setCollectionsLoading(false);
    }
  };

  const downloadCollectionsCsv = async () => {
    if (!canCollections) return;
    setError(null);
    try {
      const qs = `?from=${encodeURIComponent(collectionsFrom)}&to=${encodeURIComponent(collectionsTo)}`;
      const text = await apiFetch<string>(`/laboratory/finance/collections.csv${qs}`);
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'lab_collections.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Collections CSV download failed');
    }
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

  const renderOrderTable = (list: SummaryOrder[], mode: 'worklist' | 'enter' | 'verify') => (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[840px] text-sm">
          <thead className="bg-gradient-to-r from-slate-50 to-medical-50/60 text-left text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-semibold">Order</th>
              <th className="px-4 py-3 font-semibold">Patient</th>
              <th className="px-4 py-3 font-semibold">Tests</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold">Ordered</th>
              <th className="px-4 py-3 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((order) => (
              <tr key={order.id} className="transition-colors hover:bg-medical-50/50">
                <td className="px-4 py-3 font-mono text-xs font-bold text-medical-700">{order.orderNumber}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-800">{order.patient.firstName} {order.patient.lastName}</span>
                    {isWalkInPatient(order.patient) && (
                      <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700 ring-1 ring-violet-600/20">Walk-in</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">{order.patient.patientCode}{order.patient.phone ? ` • ${order.patient.phone}` : ''}</div>
                </td>
                <td className="max-w-[260px] px-4 py-3 text-xs text-slate-600">
                  <span title={order.items.map((i) => i.labTest.name).join(', ')}>
                    {order.items.length} test(s): {order.items.map((i) => i.labTest.name).join(', ')}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ${statusPill(order.status)}`}>
                    {order.status.replaceAll('_', ' ')}
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{new Date(order.orderedAt).toLocaleString()}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {canEnter && mode !== 'verify' && PENDING_STATUSES.includes(order.status) && (
                      <button
                        type="button"
                        onClick={() => openEntry(order.id, 'enter')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-medical-600 to-medical-500 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:shadow"
                      >
                        <FlaskConical className="h-3.5 w-3.5" /> Enter Results
                      </button>
                    )}
                    {canVerify && order.status === 'PENDING_VERIFICATION' && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEntry(order.id, 'verify')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-amber-600"
                        >
                          <CheckCircle className="h-3.5 w-3.5" /> Review
                        </button>
                        {mode === 'verify' && (
                          <button
                            type="button"
                            disabled={verifyingId === order.id}
                            onClick={() => void verifyCard(order.id, 'APPROVED')}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm disabled:opacity-60"
                          >
                            Approve
                          </button>
                        )}
                      </>
                    )}
                    {order.status === 'VERIFIED' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handlePrint(order.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Printer className="h-3.5 w-3.5" /> Print Report
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePrintBill(order.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-600"
                        >
                          <FileText className="h-3.5 w-3.5" /> Print Bill
                        </button>
                        <button
                          type="button"
                          disabled={downloadingPdfId === order.id}
                          onClick={() => void downloadPdf(order.id, order.orderNumber)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                        >
                          <Download className="h-3.5 w-3.5" /> {downloadingPdfId === order.id ? 'PDF…' : 'PDF'}
                        </button>
                      </>
                    )}
                    {isLabAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => { setPaymentReceipt(null); setPaymentOrderTotal(0); setPaymentOrderId(order.id); loadPaymentMethods(); setPaymentDialogOpen(true); }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          <Banknote className="h-3.5 w-3.5" /> Payment
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {list.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-400">
                  No orders found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  const showOperationalTabs = canOrder || canEnter || canVerify;
  const showCatalogue = canCatalogueWrite && !isSuperAdmin;
  const labTabs: Array<{ section: Section; label: string; icon: React.ComponentType<{ className?: string }>; count?: number; visible: boolean }> = [
    { section: 'overview', label: 'Overview', icon: BarChart2, visible: isSuperAdmin },
    { section: 'worklist', label: 'Worklist', icon: FileText, count: orders.length, visible: !isSuperAdmin && showOperationalTabs },
    { section: 'create', label: 'New Order', icon: Plus, visible: !isSuperAdmin && canOrder },
    { section: 'enter-results', label: 'Enter Results', icon: FlaskConical, count: pendingResultsOrders.length, visible: !isSuperAdmin && canEnter },
    { section: 'verify', label: 'Verify', icon: CheckCircle, count: pendingVerifyOrders.length, visible: !isSuperAdmin && canVerify },
    { section: 'reports', label: 'Reports & PDF', icon: FileText, count: completedOrders.length, visible: true },
    { section: 'collections', label: 'Collections', icon: Wallet, visible: canCollections },
    { section: 'catalog', label: 'Test Catalogue', icon: Search, visible: canCatalogue },
  ];

  return (
    <>
      <div className="space-y-6 print:hidden">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-medical-500 to-medical-700 text-white shadow-lg shadow-medical-600/25 ring-1 ring-white/30">
            <FlaskConical className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Laboratory</h1>
            <p className="text-sm text-slate-500">
              {isSuperAdmin ? 'Overview, catalogue, reports and collections' : 'Orders → Results → Verification → Reports, with walk-in support and Cash/UPI collections'}
            </p>
          </div>
        </div>

        {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}
        {message && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{message}</div>}

        <div className="sticky top-0 z-20 -mx-1 overflow-x-auto rounded-2xl border border-slate-200/80 bg-white/90 p-1.5 shadow-sm backdrop-blur print:hidden">
          <div className="flex min-w-max gap-1">
            {labTabs.filter((t) => t.visible).map((tab) => {
              const Icon = tab.icon;
              const active = activeSection === tab.section;
              return (
                <button
                  key={tab.section}
                  type="button"
                  onClick={() => setActiveSection(tab.section)}
                  className={`inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-all ${
                    active
                      ? 'bg-gradient-to-r from-medical-600 to-medical-500 text-white shadow-lg shadow-medical-600/25'
                      : 'text-slate-600 hover:bg-medical-50 hover:text-medical-700'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                  {typeof tab.count === 'number' && (
                    <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${active ? 'bg-white/20 text-white' : 'bg-medical-50 text-medical-700'}`}>
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {isSuperAdmin && activeSection === 'overview' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-4 font-semibold text-slate-800">Laboratory Overview</h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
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

        {!isSuperAdmin && activeSection === 'worklist' && (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="font-semibold text-slate-900">Worklist</h2>
                <p className="text-sm text-slate-500">All recent lab orders in one place. Use Enter Results or Review to open the focused popup.</p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={worklistSearch}
                    onChange={(e) => setWorklistSearch(e.target.value)}
                    placeholder="Search order, patient, code…"
                    className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm focus:border-medical-500 focus:outline-none focus:ring-2 focus:ring-medical-500/30 sm:w-72"
                  />
                </div>
                <select value={worklistStatus} onChange={(e) => setWorklistStatus(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
                  <option value="">All statuses</option>
                  {['ORDERED', 'SAMPLE_COLLECTED', 'PROCESSING', 'PENDING_VERIFICATION', 'VERIFIED', 'REJECTED', 'CANCELLED'].map((s) => (
                    <option key={s} value={s}>{s.replaceAll('_', ' ')}</option>
                  ))}
                </select>
                <button type="button" onClick={() => void loadWorklist(true)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                  Refresh
                </button>
              </div>
            </div>
            {renderOrderTable(
              orders.filter((o) => {
                const matchesStatus = !worklistStatus || o.status === worklistStatus;
                const q = worklistSearch.trim().toLowerCase();
                const matchesSearch =
                  !q ||
                  o.orderNumber.toLowerCase().includes(q) ||
                  `${o.patient.firstName} ${o.patient.lastName}`.toLowerCase().includes(q) ||
                  o.patient.patientCode.toLowerCase().includes(q) ||
                  (o.patient.phone || '').toLowerCase().includes(q);
                return matchesStatus && matchesSearch;
              }),
              'worklist',
            )}
            {hasMore && (
              <button type="button" onClick={() => void loadWorklist(false)} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50">
                Load more orders
              </button>
            )}
          </div>
        )}

        {!isSuperAdmin && activeSection === 'create' && (
          <div className="space-y-6">
            {canOrder && (
              <form onSubmit={handleCreateOrder} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <h2 className="font-semibold text-slate-900">Create Lab Order</h2>
                    <p className="text-sm text-slate-500">Registered patient or walk-in customer — lab staff enters the details manually.</p>
                  </div>
                  <div className="inline-flex rounded-2xl border border-slate-200 bg-slate-50 p-1">
                    <button
                      type="button"
                      onClick={() => setOrderMode('registered')}
                      className={`rounded-xl px-4 py-2.5 text-sm font-semibold ${orderMode === 'registered' ? 'bg-white text-medical-700 shadow-sm ring-1 ring-medical-100' : 'text-slate-600'}`}
                    >
                      Registered Patient
                    </button>
                    <button
                      type="button"
                      onClick={() => setOrderMode('walkin')}
                      className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold ${orderMode === 'walkin' ? 'bg-gradient-to-r from-violet-600 to-violet-500 text-white shadow-sm' : 'text-slate-600'}`}
                    >
                      <UserPlus className="h-4 w-4" /> Walk-in Customer
                    </button>
                  </div>
                </div>

                <div className="max-w-md">
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Priority</label>
                  <select value={orderPriority} onChange={(e) => setOrderPriority(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm focus:border-medical-500 focus:outline-none focus:ring-2 focus:ring-medical-500/30">
                    <option value="ROUTINE">Routine</option>
                    <option value="URGENT">Urgent</option>
                    <option value="STAT">STAT</option>
                  </select>
                </div>

                {orderMode === 'registered' && doctors.length > 0 && (
                  <div className="max-w-md">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Referring Doctor (optional)</label>
                    <select value={selectedDoctorId} onChange={(e) => setSelectedDoctorId(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm focus:border-medical-500 focus:outline-none focus:ring-2 focus:ring-medical-500/30">
                      <option value="">Select referring doctor...</option>
                      {doctors.map((d) => (
                        <option key={d.id} value={d.id}>
                          Dr. {d.name} ({d.specialization})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {orderMode === 'registered' ? (
                  <div className="max-w-md">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Patient *</label>
                    <Autocomplete<PatientOption>
                      required value={patientId} onChange={setPatientId}
                      fetchItems={(q) => apiFetch<PatientOption[]>(`/patients?search=${encodeURIComponent(q)}&limit=20`)}
                      getId={(p) => p.id} getLabel={(p) => `${p.firstName} ${p.lastName}`}
                      getSubLabel={(p) => `${p.patientCode} • ${p.phone}`} placeholder="Search patient..."
                    />
                  </div>
                ) : (
                  <div className="rounded-2xl border border-violet-100 bg-violet-50/50 p-4">
                    <div className="mb-3 flex items-center gap-2">
                      <span className="rounded-full bg-violet-600 px-2.5 py-1 text-[11px] font-bold text-white">Walk-in</span>
                      <span className="text-xs text-slate-500">No hospital registration. Reports and collections will show this customer as Walk-in.</span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">First Name *</label>
                        <input required value={walkIn.firstName} onChange={(e) => setWalkIn({ ...walkIn, firstName: e.target.value })} placeholder="e.g. Ramesh" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/25" />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Last Name *</label>
                        <input required value={walkIn.lastName} onChange={(e) => setWalkIn({ ...walkIn, lastName: e.target.value })} placeholder="e.g. Kumar" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/25" />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Age</label>
                        <input type="number" min="0" max="130" value={walkIn.ageYears} onChange={(e) => setWalkIn({ ...walkIn, ageYears: e.target.value })} placeholder="Years" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/25" />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Gender *</label>
                        <select value={walkIn.gender} onChange={(e) => setWalkIn({ ...walkIn, gender: e.target.value })} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/25">
                          <option>Male</option>
                          <option>Female</option>
                          <option>Other</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Mobile *</label>
                        <input required inputMode="tel" value={walkIn.phone} onChange={(e) => setWalkIn({ ...walkIn, phone: e.target.value })} placeholder="10-digit mobile" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/25" />
                      </div>
                      <div className="md:col-span-3">
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Address / Note</label>
                        <input value={walkIn.address} onChange={(e) => setWalkIn({ ...walkIn, address: e.target.value })} placeholder="Area, city (optional)" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/25" />
                      </div>
                    </div>
                  </div>
                )}
                <div>
                  <input placeholder="Search tests..." value={testSearch} onChange={(e) => setTestSearch(e.target.value)} className="w-full md:w-96 px-3 py-2 rounded-lg border text-sm mb-3" />
                  <div className="space-y-2 max-h-96 overflow-y-auto border border-slate-100 rounded-lg p-3">
                    {(() => {
                      const entries = Array.from(testsByCategory.entries());
                      if (entries.length === 0) return <div className="text-sm text-slate-400 py-2">No matching tests.</div>;
                      return entries.map(([catId, arr]) => {
                        const catName = categories.find((c) => c.id === catId)?.name || 'Other';
                        const isExpanded = expandedCategories.has(catId);
                        return (
                          <div key={catId} className="rounded-lg border border-slate-200 bg-white">
                            <button
                              type="button"
                              onClick={() => setExpandedCategories((prev) => {
                                const next = new Set(prev);
                                if (isExpanded) next.delete(catId); else next.add(catId);
                                return next;
                              })}
                              className="w-full flex items-center justify-between px-3 py-2 text-left"
                            >
                              <span className="flex items-center gap-2 font-semibold text-sm text-slate-700">
                                <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                                {catName}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-medical-50 text-medical-700 text-xs font-mono">
                                {arr.length} test{arr.length === 1 ? '' : 's'}
                              </span>
                            </button>
                            {isExpanded && (
                              <div className="border-t border-slate-100 p-3 space-y-2">
                                {arr.map((t) => (
                            <label key={t.id} className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-sm cursor-pointer transition-colors ${selectedTests.includes(t.id) ? 'bg-medical-50 border-medical-300 ring-1 ring-medical-200' : 'border-slate-200 hover:bg-slate-50'}`}>
                              <input type="checkbox" checked={selectedTests.includes(t.id)} onChange={() => toggleTest(t.id)} className="h-4 w-4 text-medical-600 border-slate-300 rounded focus:ring-medical-500" />
                              <span className="font-medium text-slate-800">{t.name}</span>
                              <span className="font-mono text-[11px] text-slate-400">({t.code})</span>
                              {orderMode === 'walkin' ? (
                                <div className="ml-auto flex items-center gap-2">
                                  <span className="text-xs text-slate-500">₹</span>
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={walkInTestPrices[t.id] ?? Number(t.price || 0)}
                                    onChange={(e) => {
                                      const val = e.target.value === '' ? 0 : Number(e.target.value);
                                      setWalkInTestPrices((prev) => ({ ...prev, [t.id]: val }));
                                    }}
                                    className="w-20 px-2 py-1 rounded border border-slate-300 text-sm text-right focus:ring-medical-500 focus:border-medical-500"
                                    placeholder="Price"
                                  />
                                </div>
                              ) : (
                                <span className="ml-auto text-xs font-semibold text-slate-600">
                                  {Number(t.price) > 0 ? `${currency}${Number(t.price).toFixed(2)}` : 'Not priced'}
                                </span>
                              )}
                            </label>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      });
                    })()}
                  </div>
                </div>
                {selectedTestObjects.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Selected test(s) include {selectedTestObjects.reduce((sum, t) => sum + t.parameters.length, 0)} parameter(s):
                    </div>
                    {selectedTestObjects.map((t) => (
                      <div key={t.id} className="rounded-xl border border-medical-100 bg-medical-50/50 p-3">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-sm font-semibold text-slate-800">{t.name}</span>
                          <span className="font-mono text-[11px] text-slate-400">{t.code}</span>
                          <span className="text-[11px] text-slate-500">
                            {t.parameters.length} parameter{t.parameters.length === 1 ? '' : 's'}
                            {t.sampleType ? ` · Sample: ${t.sampleType}` : ''}
                          </span>
                        </div>
                        {t.parameters.length > 0 ? (
                          <ul className="mt-1.5 space-y-0.5 text-xs text-slate-600">
                            {t.parameters.map((p) => (
                              <li key={p.id} className="flex flex-wrap items-baseline gap-x-2">
                                <span className="font-medium text-slate-700">{p.name}</span>
                                {p.unit && <span>({p.unit})</span>}
                                {(p.normalMin != null || p.normalMax != null) && (
                                  <span>
                                    Range: {p.normalMin ?? '—'}–{p.normalMax ?? '—'}
                                  </span>
                                )}
                                {p.referenceRange && <span className="text-slate-500">Ref: {p.referenceRange}</span>}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-1 text-xs text-slate-400">No parameters defined for this test.</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {orderMode === 'walkin' && (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                    <div className="mb-3 flex items-center gap-2">
                      <Wallet className="h-4 w-4 text-medical-600" />
                      <span className="text-sm font-semibold text-slate-800">Payment at booking</span>
                      <span className="text-xs text-slate-500">Creates the lab invoice and collection entry immediately.</span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                      <div className="flex gap-2 md:col-span-2">
                        <button
                          type="button"
                          onClick={() => setWalkInPaymentMode('PAY_LATER')}
                          className={`flex-1 rounded-xl border px-3 py-2.5 text-sm font-semibold ${walkInPaymentMode === 'PAY_LATER' ? 'border-medical-600 bg-medical-600 text-white' : 'border-slate-200 bg-white text-slate-700'}`}
                        >
                          Pay Later
                        </button>
                        <button
                          type="button"
                          onClick={() => setWalkInPaymentMode('CASH')}
                          className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold ${walkInPaymentMode === 'CASH' ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-200 bg-white text-slate-700'}`}
                        >
                          <Banknote className="h-4 w-4" /> Cash
                        </button>
                        <button
                          type="button"
                          onClick={() => setWalkInPaymentMode('UPI')}
                          className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold ${walkInPaymentMode === 'UPI' ? 'border-sky-600 bg-sky-600 text-white' : 'border-slate-200 bg-white text-slate-700'}`}
                        >
                          <CreditCard className="h-4 w-4" /> UPI
                        </button>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Amount ({currency})</label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={walkInPaymentMode === 'PAY_LATER'}
                          value={walkInPaymentAmount}
                          onChange={(e) => setWalkInPaymentAmount(e.target.value)}
                          placeholder={totalPrice > 0 ? totalPrice.toFixed(2) : 'Full bill'}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm disabled:bg-slate-100"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">UPI Reference</label>
                        <input
                          disabled={walkInPaymentMode !== 'UPI'}
                          value={walkInPaymentRef}
                          onChange={(e) => setWalkInPaymentRef(e.target.value)}
                          placeholder="Optional"
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm disabled:bg-slate-100"
                        />
                      </div>
                    </div>
                    <p className="mt-2 text-[11px] text-slate-500">Leave amount blank to collect the full bill total of {currency}{totalPrice.toFixed(2)}.</p>
                  </div>
                )}
                {selectedTests.length > 0 && (
                  <div className="flex items-center justify-between rounded-2xl bg-gradient-to-r from-medical-600 to-medical-500 p-4 text-white shadow-sm">
                    <span className="text-sm font-medium">{selectedTests.length} test(s) selected</span>
                    <span className="text-lg font-bold">Total: {currency}{totalPrice.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-end">
                  <button type="submit" disabled={creatingOrder} className="rounded-xl bg-gradient-to-r from-medical-600 to-medical-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-medical-600/20 disabled:opacity-60">
                    {creatingOrder ? 'Creating…' : orderMode === 'walkin' ? 'Create Walk-in Lab Order' : 'Create Lab Order'}
                  </button>
                </div>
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
                          <td className="px-4 py-2 text-xs text-slate-500">{t.parameters.length} parameter(s)</td>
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
              <div className="space-y-3">
                {renderOrderTable(pendingResultsOrders, 'enter')}
                {hasMore && <button onClick={() => loadWorklist(false)} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-600 shadow-sm hover:bg-slate-50">Load more</button>}
              </div>
            )}

            {entryLoading && entryOpen && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400 shadow-sm">Loading order…</div>}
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
              <div className="space-y-3">
                {renderOrderTable(pendingVerifyOrders, 'verify')}
                {hasMore && <button onClick={() => loadWorklist(false)} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-600 shadow-sm hover:bg-slate-50">Load more</button>}
              </div>
            )}

            {entryLoading && entryOpen && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400 shadow-sm">Loading order…</div>}
          </div>
        )}

        {activeSection === 'catalog' && (
          <div className="space-y-5">
            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:flex-row md:items-end">
              <div className="flex-1">
                <h2 className="mb-1 text-lg font-bold text-slate-900">Test Catalogue</h2>
                <p className="text-sm text-slate-500">All laboratory tests organised by category. Expand a test to see its parameters, units, and reference ranges.</p>
              </div>
              {canCatalogueWrite && (
                <div className="flex gap-2">
                  <button onClick={() => { setShowNewTestModal(true); initEditForm(); }} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-medical-600 to-medical-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-medical-600/20"><Plus className="w-4 h-4" /> Add Test</button>
                  <button onClick={() => { setNewCategory({ code: '', name: '' }); setShowNewCategoryModal(true); }} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"><Plus className="w-4 h-4" /> Add Category</button>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input placeholder="Search test code or name…" value={catalogSearch} onChange={(e) => setCatalogSearch(e.target.value)} className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm focus:border-medical-500 focus:outline-none focus:ring-2 focus:ring-medical-500/30" />
              </div>
              <select value={catalogCategoryFilter} onChange={(e) => setCatalogCategoryFilter(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm lg:w-64">
                <option value="">All Categories</option>
                {[...categories].sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <span className="rounded-full bg-medical-50 px-3 py-1.5 text-xs font-bold text-medical-700">{catalogFilteredTests.length} test(s)</span>
            </div>

            {[...categories].sort((a, b) => a.name.localeCompare(b.name)).map((cat) => {
              const catTests = catalogFilteredTests.filter((t) => t.categoryId === cat.id);
              if (catTests.length === 0) return null;
              return (
                <div key={cat.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-medical-50/80 to-white px-5 py-3">
                    <h3 className="text-sm font-bold uppercase tracking-wide text-medical-800">{cat.name}</h3>
                    <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-slate-500 ring-1 ring-slate-200">{catTests.length} test(s)</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] text-left text-sm">
                      <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">Code</th>
                          <th className="px-4 py-2.5 font-semibold">Test</th>
                          <th className="px-4 py-2.5 font-semibold">Sample</th>
                          <th className="px-4 py-2.5 font-semibold">Parameters</th>
                          <th className="px-4 py-2.5 font-semibold">Price</th>
                          <th className="px-4 py-2.5 font-semibold">Status</th>
                          {canCatalogueWrite && <th className="px-4 py-2.5 text-right font-semibold">Actions</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {catTests.map((t) => (
                          <React.Fragment key={t.id}>
                            <tr className="hover:bg-medical-50/50">
                              <td className="px-4 py-2.5 font-mono text-xs font-semibold text-medical-700">{t.code}</td>
                              <td className="px-4 py-2.5 font-medium text-slate-800">{t.name}</td>
                              <td className="px-4 py-2.5 text-xs text-slate-500">{t.sampleType}</td>
                              <td className="px-4 py-2.5 text-xs text-slate-600">
                                <button
                                  type="button"
                                  onClick={() => setExpandedCatalogParams((prev) => ({ ...prev, [t.id]: !prev[t.id] }))}
                                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-2.5 py-1 font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-white"
                                >
                                  {t.parameters.length} parameter(s)
                                  {expandedCatalogParams[t.id] ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                                </button>
                              </td>
                              <td className="px-4 py-2.5 font-semibold text-slate-800">{currency}{Number(t.price).toFixed(2)}</td>
                              <td className="px-4 py-2.5">
                                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${t.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{t.isActive ? 'Active' : 'Inactive'}</span>
                              </td>
                              {canCatalogueWrite && (
                                <td className="px-4 py-2.5 text-right">
                                  <button onClick={() => startEditTest(t)} className="text-xs font-semibold text-medical-700 hover:underline">Edit Details</button>
                                </td>
                              )}
                            </tr>
                            {expandedCatalogParams[t.id] && (
                              <tr>
                                <td colSpan={canCatalogueWrite ? 7 : 6} className="bg-slate-50 px-4 py-3">
                                  <div className="flex flex-wrap gap-1.5">
                                    {t.parameters.map((p) => (
                                      <span key={p.id} className="rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
                                        {p.name}{p.unit ? ` • ${p.unit}` : ''}{p.referenceRange ? ` • Ref: ${p.referenceRange}` : ''}
                                      </span>
                                    ))}
                                    {t.parameters.length === 0 && <span className="text-xs text-slate-400">No parameters configured.</span>}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}

            {catalogFilteredTests.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-12 text-center text-sm text-slate-400">No tests found for this search/filter.</div>
            )}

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

        {activeSection === 'collections' && canCollections && (
          <div className="space-y-5">
            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="flex items-center gap-2 font-semibold text-slate-900"><Wallet className="h-5 w-5 text-medical-600" /> Lab Collections</h2>
                <p className="text-sm text-slate-500">Cash and UPI collected against lab invoices, with refunds and a receipt-wise ledger.</p>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">From</label>
                  <input type="date" value={collectionsFrom} onChange={(e) => setCollectionsFrom(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">To</label>
                  <input type="date" value={collectionsTo} onChange={(e) => setCollectionsTo(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const today = localDateInput(new Date());
                    setCollectionsFrom(today);
                    setCollectionsTo(today);
                    setCollectionsLoadedKey('');
                  }}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Today
                </button>
                <button type="button" onClick={() => void loadCollections()} className="rounded-xl bg-gradient-to-r from-medical-600 to-medical-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-medical-600/20">
                  Apply
                </button>
                <button type="button" onClick={() => void downloadCollectionsCsv()} className="inline-flex items-center gap-2 rounded-xl border border-medical-100 bg-medical-50 px-4 py-2.5 text-sm font-semibold text-medical-700 hover:bg-medical-100">
                  <FileSpreadsheet className="h-4 w-4" /> CSV
                </button>
              </div>
            </div>

            {collectionsLoading && !collections && (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" />
                ))}
              </div>
            )}

            {collections && (
              <>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  <div className="rounded-2xl bg-gradient-to-br from-slate-900 to-medical-900 p-4 text-white shadow-lg">
                    <div className="flex items-center gap-2 text-xs font-medium text-white/70"><Wallet className="h-4 w-4" /> Net Collected</div>
                    <div className="tnum mt-1 text-2xl font-bold">{currency}{collections.totals.netCollected.toFixed(2)}</div>
                    <div className="text-[11px] text-white/60">Gross {currency}{collections.totals.grossCollected.toFixed(2)} − Refunds {currency}{collections.totals.refunds.toFixed(2)}</div>
                  </div>
                  <div className="rounded-2xl border border-emerald-100 bg-gradient-to-br from-emerald-50 to-white p-4 shadow-sm">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700"><Banknote className="h-4 w-4" /> Cash</div>
                    <div className="tnum mt-1 text-2xl font-bold text-emerald-700">{currency}{collections.totals.cash.toFixed(2)}</div>
                    <div className="text-[11px] text-slate-500">{collections.byMethod.find((m) => m.code === 'CASH')?.count || 0} payment(s)</div>
                  </div>
                  <div className="rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50 to-white p-4 shadow-sm">
                    <div className="flex items-center gap-2 text-xs font-semibold text-sky-700"><CreditCard className="h-4 w-4" /> UPI</div>
                    <div className="tnum mt-1 text-2xl font-bold text-sky-700">{currency}{collections.totals.upi.toFixed(2)}</div>
                    <div className="text-[11px] text-slate-500">{collections.byMethod.find((m) => m.code === 'UPI')?.count || 0} payment(s)</div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="text-xs font-semibold text-slate-500">Billed / Outstanding</div>
                    <div className="tnum mt-1 text-lg font-bold text-slate-900">{currency}{collections.totals.billed.toFixed(2)}</div>
                    <div className="tnum text-[11px] text-amber-700">Outstanding {currency}{collections.totals.outstanding.toFixed(2)}</div>
                  </div>
                </div>

                {collections.byMethod.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {collections.byMethod.map((m) => (
                      <span key={m.code} className="tnum inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                        {m.name}: {currency}{m.amount.toFixed(2)} <span className="text-slate-400">({m.count})</span>
                      </span>
                    ))}
                    {collections.totals.refunds > 0 && (
                      <span className="tnum inline-flex items-center gap-2 rounded-full bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 ring-1 ring-red-100">
                        Refunds: −{currency}{collections.totals.refunds.toFixed(2)}
                      </span>
                    )}
                  </div>
                )}

                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="border-b border-slate-100 bg-slate-50 px-5 py-3 text-sm font-semibold text-slate-800">
                    Payment Ledger ({collections.ledger.length})
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[900px] text-left text-sm">
                      <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Date</th>
                          <th className="px-4 py-3 font-semibold">Receipt</th>
                          <th className="px-4 py-3 font-semibold">Patient</th>
                          <th className="px-4 py-3 font-semibold">Method</th>
                          <th className="px-4 py-3 text-right font-semibold">Amount</th>
                          <th className="px-4 py-3 font-semibold">Reference</th>
                          <th className="px-4 py-3 font-semibold">Received By</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {collections.ledger.map((row) => (
                          <tr key={`${row.kind}-${row.id}`} className="hover:bg-medical-50/40">
                            <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{new Date(row.date).toLocaleString()}</td>
                            <td className="px-4 py-3">
                              <div className="font-mono text-xs font-semibold text-slate-800">{row.receiptNumber}</div>
                              <div className="text-[11px] text-slate-400">{row.invoiceNumber}</div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-slate-800">{row.patientName}</span>
                                {row.isWalkIn && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700 ring-1 ring-violet-600/20">Walk-in</span>}
                              </div>
                              <div className="text-[11px] text-slate-500">{row.patientCode}{row.phone ? ` • ${row.phone}` : ''}</div>
                            </td>
                            <td className="px-4 py-3">
                              <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${row.methodCode === 'CASH' ? 'bg-emerald-50 text-emerald-700' : row.methodCode === 'UPI' ? 'bg-sky-50 text-sky-700' : row.kind === 'REFUND' ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-600'}`}>
                                {row.methodName}
                              </span>
                            </td>
                            <td className={`tnum whitespace-nowrap px-4 py-3 text-right font-bold ${row.amount < 0 ? 'text-red-600' : 'text-slate-900'}`}>
                              {row.amount < 0 ? '−' : ''}{currency}{Math.abs(row.amount).toFixed(2)}
                            </td>
                            <td className="max-w-[180px] truncate px-4 py-3 text-xs text-slate-500" title={row.referenceNo}>{row.referenceNo || '—'}</td>
                            <td className="px-4 py-3 text-xs text-slate-500">{row.receivedByName || '—'}</td>
                          </tr>
                        ))}
                        {collections.ledger.length === 0 && (
                          <tr><td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-400">No lab collections in this date range.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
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

            {completedOrders.length > 0 && (
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-100 bg-slate-50 px-5 py-3 text-sm font-semibold text-slate-800">Verified Reports</div>
                <div className="divide-y divide-slate-100">
                  {completedOrders.slice(0, 20).map((o) => (
                    <div key={o.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50">
                      <div className="flex items-center gap-3">
                        <FileText className="h-5 w-5 text-emerald-600" />
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-medical-700">{o.orderNumber}</span>
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">VERIFIED</span>
                            {isWalkInPatient(o.patient) && (
                              <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700 ring-1 ring-violet-600/20">Walk-in</span>
                            )}
                          </div>
                          <div className="text-sm font-medium text-slate-800">{o.patient.firstName} {o.patient.lastName}</div>
                          <div className="text-[11px] text-slate-500">{o.patient.patientCode} • {o.items.length} test(s) • {new Date(o.orderedAt).toLocaleDateString()}</div>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => void handlePrint(o.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white">
                          <Printer className="h-3.5 w-3.5" /> Print
                        </button>
                        <button
                          type="button"
                          disabled={downloadingPdfId === o.id}
                          onClick={() => void downloadPdf(o.id, o.orderNumber)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                        >
                          <Download className="h-3.5 w-3.5" /> {downloadingPdfId === o.id ? 'Downloading…' : 'Download PDF'}
                        </button>
                      </div>
                    </div>
                  ))}
                  {completedOrders.length > 20 && <div className="px-5 py-3 text-center text-xs text-slate-500">Showing 20 of {completedOrders.length} verified orders loaded.</div>}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <Dialog
        open={entryOpen}
        onOpenChange={(open) => {
          if (!open) requestCloseEntry();
        }}
        title={
          entry
            ? `${entryMode === 'enter' ? 'Enter Results' : 'Review & Verify'} — ${entry.orderNumber}`
            : entryMode === 'enter'
              ? 'Enter Results'
              : 'Review & Verify'
        }
        description={
          entry
            ? `${entry.patient.firstName} ${entry.patient.lastName} • ${entry.patient.patientCode} • ${entry.items.length} test(s)`
            : 'Loading order details…'
        }
        wide
        footer={
          entry ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {entryMode === 'enter' && canOrder && entry.status === 'ORDERED' && (
                <button type="button" disabled={saving} onClick={() => void cancelOrder(entry.id)} className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 disabled:opacity-60">
                  Cancel Order
                </button>
              )}
              <button type="button" disabled={saving || verifyingId === entry.id} onClick={requestCloseEntry} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                Close
              </button>
              {entryMode === 'enter' && (
                <>
                  <button type="button" disabled={saving} onClick={() => void saveEntry('draft')} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                    Save Draft
                  </button>
                  {canEnter && (
                    <button type="button" disabled={saving} onClick={() => void saveEntry('submit')} className="rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm disabled:opacity-60">
                      {saving ? 'Saving…' : 'Submit for Verification'}
                    </button>
                  )}
                  {canVerify && (
                    <button type="button" disabled={saving} onClick={() => void saveEntry('verify')} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm disabled:opacity-60">
                      {saving ? 'Saving…' : 'Save & Verify'}
                    </button>
                  )}
                </>
              )}
              {entryMode === 'verify' && entry.status === 'PENDING_VERIFICATION' && (
                <>
                  <button type="button" disabled={verifyingId === entry.id} onClick={() => void verifyCard(entry.id, 'REJECTED')} className="rounded-xl bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 disabled:opacity-60">
                    Reject
                  </button>
                  <button type="button" disabled={verifyingId === entry.id} onClick={() => void verifyCard(entry.id, 'APPROVED')} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm disabled:opacity-60">
                    {verifyingId === entry.id ? 'Verifying…' : 'Approve & Finalize'}
                  </button>
                </>
              )}
              {entry.status === 'VERIFIED' && (
                <>
                  <button type="button" onClick={() => void handlePrint(entry.id)} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                    <Printer className="h-4 w-4" /> Print Report
                  </button>
                  <button type="button" onClick={() => void handlePrintBill(entry.id)} className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-semibold text-white hover:bg-amber-600">
                    <FileText className="h-4 w-4" /> Print Bill
                  </button>
                  <button
                    type="button"
                    disabled={downloadingPdfId === entry.id}
                    onClick={() => void downloadPdf(entry.id, entry.orderNumber)}
                    className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                  >
                    <Download className="h-4 w-4" /> {downloadingPdfId === entry.id ? 'Downloading…' : 'Download PDF'}
                  </button>
                </>
              )}
            </div>
          ) : undefined
        }
      >
        {entryLoading || !entry ? (
          <div className="space-y-3 py-4">
            <div className="h-20 animate-pulse rounded-2xl bg-slate-100" />
            <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />
            <div className="h-32 animate-pulse rounded-2xl bg-slate-100" />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[linear-gradient(135deg,#EFFAF7,#F0F9FF)] px-4 py-3 ring-1 ring-medical-100">
              <span className="font-semibold text-slate-900">
                {entry.patient.firstName} {entry.patient.lastName}
              </span>
              {isWalkInPatient(entry.patient) && (
                <span className="rounded-full bg-violet-600 px-2.5 py-0.5 text-[11px] font-bold text-white">Walk-in</span>
              )}
              <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ${statusPill(entry.status)}`}>
                {entry.status.replaceAll('_', ' ')}
              </span>
              {entry.patient.gender && <span className="text-xs text-slate-500">{entry.patient.gender}{entry.patient.ageYears != null ? ` • ${entry.patient.ageYears} yrs` : ''}</span>}
              {entry.patient.phone && <span className="text-xs text-slate-500">{entry.patient.phone}</span>}
              <span className="ml-auto hidden text-xs text-slate-400 sm:block">Press Enter to move to the next result</span>
            </div>

            {entryMode === 'verify' && entry.status === 'VERIFIED' && (
              <div className="flex items-center gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700 ring-1 ring-emerald-100">
                <CheckCircle className="h-5 w-5" /> This report is verified and finalized.
              </div>
            )}

            {entry.items.map((item) => (
              <section key={item.id} className="overflow-hidden rounded-2xl border border-slate-200">
                <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <FlaskConical className="h-4 w-4 text-medical-600" />
                    <span className="text-sm font-bold text-slate-800">{item.labTest.name}</span>
                    <span className="font-mono text-[11px] font-semibold text-slate-400">{item.labTest.code}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500">
                    <span>Sample: {item.labTest.sampleType}</span>
                    <span className={`inline-flex rounded-full px-2 py-0.5 font-semibold ring-1 ${statusPill(item.status)}`}>{item.status.replaceAll('_', ' ')}</span>
                  </div>
                </header>

                {entryMode === 'enter' ? (
                  <div>
                    <div className="hidden grid-cols-[1.5fr_1fr_1.2fr_0.6fr] gap-3 border-b border-slate-100 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400 md:grid">
                      <span>Parameter</span>
                      <span>Unit</span>
                      <span>Reference Range</span>
                      <span>Result</span>
                      <span>Flag</span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {item.labTest.parameters.map((p) => {
                        const val = paramValues[`${item.id}:${p.id}`] || '';
                        const flag = flagFor(val, p);
                        return (
                          <div key={p.id} className="grid gap-2 px-4 py-3 md:grid-cols-[1.5fr_0.5fr_1fr_1fr_0.5fr] md:items-center md:gap-3">
                            <label className="text-sm font-medium text-slate-700">
                              {p.name}
                              <span className="block text-[11px] font-normal text-slate-400 md:hidden">
                                {p.unit || '—'} • Ref: {p.referenceRange || '—'}
                              </span>
                            </label>
                            <span className="hidden text-sm text-slate-500 md:block">{p.unit || '—'}</span>
                            <span className="hidden text-xs text-slate-500 md:block">{p.referenceRange || '—'}</span>
                            <div className="flex items-center gap-2">
                              <input
                                data-result-input
                                value={val}
                                onChange={(e) => setParamValues((prev) => ({ ...prev, [`${item.id}:${p.id}`]: e.target.value }))}
                                onKeyDown={handleResultKeyDown}
                                placeholder="Result"
                                className={`w-full rounded-xl border px-3 py-2.5 text-sm focus:outline-none focus:ring-2 ${
                                  flag === 'HIGH'
                                    ? 'border-red-300 bg-red-50 focus:ring-red-500/25'
                                    : flag === 'LOW'
                                      ? 'border-amber-300 bg-amber-50 focus:ring-amber-500/25'
                                      : 'border-slate-200 focus:border-medical-500 focus:ring-medical-500/25'
                                }`}
                              />
                              {flag && (
                                <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${flag === 'HIGH' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>
                                  {flag}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3">
                      <input
                        placeholder="Technician notes for this test (optional)"
                        value={itemNotes[item.id] || ''}
                        onChange={(e) => setItemNotes((prev) => ({ ...prev, [item.id]: e.target.value }))}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm focus:border-medical-500 focus:outline-none focus:ring-2 focus:ring-medical-500/25"
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="hidden grid-cols-[1.5fr_1fr_1.2fr_0.6fr] gap-3 border-b border-slate-100 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400 md:grid">
                      <span>Parameter</span>
                      <span>Unit</span>
                      <span>Reference Range</span>
                      <span>Result</span>
                      <span>Flag</span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {(item.results[0]?.parameters || []).map((rp) => {
                        const param = item.labTest.parameters.find((p) => p.name === rp.labTestParameter.name);
                        return (
                          <div key={rp.labTestParameter.name} className="grid gap-1 px-4 py-3 text-sm md:grid-cols-[1.5fr_0.5fr_1fr_1fr_0.5fr] md:items-center md:gap-3">
                            <span className="font-medium text-slate-700">{rp.labTestParameter.name}</span>
                            <span className="hidden text-slate-500 md:block">{param?.unit || '—'}</span>
                            <span className="hidden text-xs text-slate-500 md:block">{param?.referenceRange || '—'}</span>
                            <span className="font-mono font-semibold text-slate-900">
                              {rp.value || '—'}
                              {rp.abnormalFlag && (
                                <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${rp.abnormalFlag === 'HIGH' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>
                                  {rp.abnormalFlag}
                                </span>
                              )}
                            </span>
                          </div>
                        );
                      })}
                      {(!item.results[0]?.parameters || item.results[0].parameters.length === 0) && (
                        <div className="px-4 py-6 text-center text-sm text-slate-400">No result values entered yet.</div>
                      )}
                    </div>
                    {item.results[0]?.technicianNotes && (
                      <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3 text-sm text-slate-600">
                        <strong className="font-semibold text-slate-700">Technician notes:</strong> {item.results[0].technicianNotes}
                      </div>
                    )}
                  </div>
                )}
              </section>
            ))}
          </div>
        )}
      </Dialog>

      <ConfirmDialog
        open={showDiscardEntry}
        onOpenChange={setShowDiscardEntry}
        title="Discard unsaved results?"
        message="You have unsaved result changes in this popup. Close without saving?"
        confirmLabel="Discard Changes"
        danger
        onConfirm={() => {
          setShowDiscardEntry(false);
          setEntryOpen(false);
          setEntry(null);
          setSelectedId(null);
        }}
      />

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

      {customInvoiceOrderId && (
        <Dialog
          open={true}
          onOpenChange={closeCustomInvoiceModal}
          title="Create Custom Invoice"
          description="Enter custom prices for each test. The invoice will be created with these prices instead of the catalog prices."
        >
          <form onSubmit={handleCreateCustomInvoice} className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3 max-h-80 overflow-y-auto">
              {customInvoiceItems.map((item, idx) => (
                <div key={item.labOrderItemId} className="flex items-center gap-2 px-2 py-2 border-b border-slate-100 last:border-0">
                  <span className="w-2/5 text-sm font-medium text-slate-700 truncate">{item.testName}</span>
                  <span className="text-[11px] text-slate-400">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={item.customPrice}
                    onChange={(e) => {
                      const val = e.target.value === '' ? 0 : Number(e.target.value);
                      setCustomInvoiceItems((prev) => prev.map((it, i) => (i === idx ? { ...it, customPrice: val } : it)));
                    }}
                    className="w-24 px-2 py-1 rounded border border-slate-300 text-sm text-right focus:ring-violet-500 focus:border-violet-500"
                  />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Discount (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={customInvoiceDiscount}
                  onChange={(e) => setCustomInvoiceDiscount(e.target.value === '' ? 0 : Number(e.target.value))}
                  className="w-full px-2 py-1.5 rounded border border-slate-300 text-sm focus:ring-violet-500 focus:border-violet-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Tax %</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  value={customInvoiceTaxPercent}
                  onChange={(e) => setCustomInvoiceTaxPercent(e.target.value === '' ? 0 : Number(e.target.value))}
                  className="w-full px-2 py-1.5 rounded border border-slate-300 text-sm focus:ring-violet-500 focus:border-violet-500"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button type="button" onClick={closeCustomInvoiceModal} className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-semibold hover:bg-violet-700">Create Invoice</button>
            </div>
          </form>
        </Dialog>
      )}

      {paymentDialogOpen && (
        <Dialog
          open={true}
          onOpenChange={(open) => { if (!open) { setPaymentDialogOpen(false); setPaymentOrderId(null); } }}
          title="Record Lab Payment"
          description={`Enter payment details for this lab order. Bill amount: ${currency}${paymentOrderTotal.toFixed(2)}`}
        >
          <form onSubmit={handleRecordPayment} className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Method *</label>
                  <select
                    value={paymentMethodId}
                    onChange={(e) => setPaymentMethodId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm focus:border-medical-500 focus:outline-none focus:ring-2 focus:ring-medical-500/30"
                  >
                    <option value="">Select payment method</option>
                    {paymentMethods.map((m) => (
                      <option key={m.id} value={m.id}>{m.name} ({m.code})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (₹) *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={paymentAmount || paymentOrderTotal.toFixed(2)}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm focus:border-medical-500 focus:outline-none focus:ring-2 focus:ring-medical-500/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Reference No. (optional)</label>
                  <input
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value)}
                    placeholder="UPI ref / cheque no."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm focus:border-medical-500 focus:outline-none focus:ring-2 focus:ring-medical-500/30"
                  />
                </div>
              </div>
              <div className="mt-3">
                <label className="block text-xs font-semibold text-slate-600 mb-1">Notes (optional)</label>
                <textarea
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  rows={2}
                  placeholder="Payment notes..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm focus:border-medical-500 focus:outline-none focus:ring-2 focus:ring-medical-500/30"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button type="button" onClick={() => { setPaymentDialogOpen(false); setPaymentOrderId(null); }} className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60" disabled={recordingPayment}>
                Cancel
              </button>
              <button type="submit" disabled={recordingPayment || !paymentMethodId || !paymentAmount} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-60">
                {recordingPayment ? 'Recording…' : 'Record Payment'}
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {paymentReceipt && printReceiptOrderId && (
        <Dialog
          open={true}
          onOpenChange={(open) => { if (!open) { setPaymentReceipt(null); setPrintReceiptOrderId(null); } }}
          title="Payment Receipt"
          description="Print this receipt for the patient."
        >
          <div className="rounded-xl border border-slate-200 bg-white p-6 max-w-md">
            <div className="mb-4 border-b border-slate-200 pb-2 flex items-start justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-900">{hospital.hospitalName}</h3>
                <p className="text-xs text-slate-500">{hospital.phone || ''}</p>
              </div>
              <div className="text-right">
                <div className="text-[10pt] font-bold uppercase tracking-wider border border-slate-900 px-2 py-0.5">PAYMENT RECEIPT</div>
                <div className="text-xs text-slate-600 mt-0.5">Receipt: {paymentReceipt.receiptNumber}</div>
              </div>
            </div>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between border-b border-slate-100 pb-2">
                <span className="text-slate-500">Amount</span>
                <span className="font-semibold">₹{paymentReceipt.amount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-2">
                <span className="text-slate-500">Method</span>
                <span className="font-semibold">{paymentReceipt.methodName}</span>
              </div>
              {paymentReceipt.referenceNo && (
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <span className="text-slate-500">Reference</span>
                  <span className="font-semibold text-[11px]">{paymentReceipt.referenceNo}</span>
                </div>
              )}
              <div className="flex justify-between border-b border-slate-100 pb-2">
                <span className="text-slate-500">Received By</span>
                <span className="font-semibold">{paymentReceipt.receivedByName}</span>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-2">
                <span className="text-slate-500">Date</span>
                <span className="font-semibold">{new Date().toLocaleDateString()}</span>
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => window.print()} className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold hover:bg-medical-700">
                Print Receipt
              </button>
              <button type="button" onClick={() => { setPaymentReceipt(null); setPrintReceiptOrderId(null); }} className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50">
                Close
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {printOrder && <LabReportPrintSheet hospital={hospital} order={printOrder} />}

      {printBillOrder && (
        <Dialog
          open={true}
          onOpenChange={(open) => { if (!open) setPrintBillOrder(null); }}
          title="Laboratory Bill"
          description={`Bill for ${printBillOrder.orderNumber}`}
        >
          <LabBillPrintSheet hospital={hospital} order={printBillOrder} />
        </Dialog>
      )}
    </>
  );
}
