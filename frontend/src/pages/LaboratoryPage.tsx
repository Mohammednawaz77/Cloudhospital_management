import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle, FlaskConical, Plus, Printer, TestTube, Trash2, XCircle } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { LabReportPrintSheet, LabPrintOrder } from '../components/LabReportPrintSheet';
import { Autocomplete } from '../components/Autocomplete';

interface LabParameter {
  id: string;
  name: string;
  unit: string | null;
  referenceRange: string | null;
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
  samples: Array<{ id: string; sampleCode: string; status: string }>;
  items: LabOrderItem[];
}

interface PatientOption {
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string;
  phone: string;
}

type Tab = 'create' | 'orders' | 'catalogue';
const PAGE = 20;
const newParam = () => ({ name: '', unit: '', referenceRange: '' });

export function LaboratoryPage() {
  const { hasPermission, hospital } = useAuth();
  const currency = hospital.currencySymbol || '₹';
  const [tab, setTab] = useState<Tab>('orders');
  const [orders, setOrders] = useState<LabOrder[]>([]);
  const [tests, setTests] = useState<LabTest[]>([]);
  const [categories, setCategories] = useState<LabCategory[]>([]);
  const [hasMore, setHasMore] = useState(false);

  const [patientId, setPatientId] = useState('');
  const [selectedTests, setSelectedTests] = useState<string[]>([]);
  const [testSearch, setTestSearch] = useState('');

  const [detail, setDetail] = useState<LabOrder | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editingItem, setEditingItem] = useState<LabOrderItem | null>(null);
  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [techNotes, setTechNotes] = useState('');

  const [newTest, setNewTest] = useState({ categoryId: '', code: '', name: '', sampleType: 'Blood', price: '', parameters: [newParam()] });
  const [newCategory, setNewCategory] = useState({ code: '', name: '' });

  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [printOrder, setPrintOrder] = useState<LabPrintOrder | null>(null);

  const loadOrders = async (reset = false) => {
    const skip = reset ? 0 : orders.length;
    const rows = await apiFetch<LabOrder[]>(`/laboratory/orders?take=${PAGE}&skip=${skip}`);
    setOrders((prev) => (reset ? rows : [...prev, ...rows]));
    setHasMore(rows.length === PAGE);
  };

  const loadBase = async () => {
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
    await loadOrders(true);
    setLoading(false);
  };

  useEffect(() => {
    loadBase();
  }, []);

  const selectedTestObjects = useMemo(() => tests.filter((t) => selectedTests.includes(t.id)), [tests, selectedTests]);
  const totalPrice = selectedTestObjects.reduce((s, t) => s + Number(t.price || 0), 0);

  const filteredTests = useMemo(() => {
    const q = testSearch.trim().toLowerCase();
    const active = tests.filter((t) => t.isActive);
    if (!q) return active;
    return active.filter((t) => t.name.toLowerCase().includes(q) || t.code.toLowerCase().includes(q));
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

  const toggleTest = (id: string) =>
    setSelectedTests((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    if (!patientId) return setError('Select a patient');
    if (selectedTests.length === 0) return setError('Select at least one test');
    try {
      const order = await apiFetch<LabOrder>('/laboratory/orders', { method: 'POST', body: JSON.stringify({ patientId, testIds: selectedTests }) });
      setSelectedTests([]);
      setTestSearch('');
      setTab('orders');
      setMessage(`${order.orderNumber} created.`);
      await loadOrders(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create lab order');
    }
  };

  const handleCreateTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/laboratory/tests', {
        method: 'POST',
        body: JSON.stringify({
          categoryId: newTest.categoryId,
          code: newTest.code,
          name: newTest.name,
          sampleType: newTest.sampleType,
          price: Number(newTest.price),
          parameters: newTest.parameters.map((p) => ({ name: p.name, unit: p.unit || undefined, referenceRange: p.referenceRange || undefined })),
        }),
      });
      setNewTest({ categoryId: newTest.categoryId, code: '', name: '', sampleType: 'Blood', price: '', parameters: [newParam()] });
      await loadBase();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create test');
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/laboratory/categories', { method: 'POST', body: JSON.stringify(newCategory) });
      setNewCategory({ code: '', name: '' });
      await loadBase();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create category');
    }
  };

  const toggleTestActive = async (t: LabTest) => {
    setError(null);
    try {
      await apiFetch(`/laboratory/tests/${t.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: !t.isActive }) });
      await loadBase();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update test');
    }
  };

  const openDetail = async (orderId: string) => {
    setDetailLoading(true);
    setError(null);
    try {
      const d = await apiFetch<LabOrder>(`/laboratory/orders/${orderId}`);
      setDetail(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load order');
    } finally {
      setDetailLoading(false);
    }
  };

  const collectSample = async (order: LabOrder, sampleType: string) => {
    setError(null);
    try {
      await apiFetch('/laboratory/samples', { method: 'POST', body: JSON.stringify({ labOrderId: order.id, sampleType }) });
      setDetail(null);
      await loadOrders(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to collect sample');
    }
  };

  const cancelOrder = async (orderId: string) => {
    setError(null);
    try {
      await apiFetch(`/laboratory/orders/${orderId}/cancel`, { method: 'PATCH' });
      setDetail(null);
      await loadOrders(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel order');
    }
  };

  const openResultEditor = (item: LabOrderItem) => {
    setEditingItem(item);
    const initial: Record<string, string> = {};
    for (const p of item.labTest.parameters) {
      initial[p.id] = item.results[0]?.parameters.find((rp) => rp.labTestParameter.name === p.name)?.value || '';
    }
    setParamValues(initial);
    setTechNotes('');
  };

  const submitResult = async (submitForVerification: boolean) => {
    if (!editingItem) return;
    setError(null);
    try {
      await apiFetch('/laboratory/results', {
        method: 'POST',
        body: JSON.stringify({
          labOrderItemId: editingItem.id,
          submit: submitForVerification,
          technicianNotes: techNotes || undefined,
          parameters: editingItem.labTest.parameters.map((p) => ({ labTestParameterId: p.id, value: paramValues[p.id] || '' })),
        }),
      });
      setEditingItem(null);
      if (detail) setDetail(null);
      await loadOrders(true);
      setMessage(submitForVerification ? 'Results submitted for verification.' : 'Draft saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save results');
    }
  };

  const verifyResult = async (resultId: string, decision: 'APPROVED' | 'REJECTED') => {
    setError(null);
    const comments = decision === 'REJECTED' ? window.prompt('Reason for rejection / correction request:') || 'Correction required' : 'Verified by Lab Admin';
    try {
      await apiFetch(`/laboratory/results/${resultId}/verify`, { method: 'POST', body: JSON.stringify({ decision, comments }) });
      setDetail(null);
      await loadOrders(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    }
  };

  const handlePrint = (order: LabPrintOrder) => {
    setPrintOrder(order);
    setTimeout(() => window.print(), 60);
  };

  return (
    <>
      <div className="space-y-6 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Laboratory</h1>
          <p className="text-sm text-slate-500">Create orders, collect samples, enter & verify results, print reports</p>
        </div>

        {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}
        {message && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{message}</div>}
        {loading && <div className="p-6 text-center text-sm text-slate-400">Loading...</div>}

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-sm font-semibold">
          {([
            ['create', 'Create Lab Order'],
            ['orders', `Orders (${orders.length})`],
            ['catalogue', 'Test Catalogue'],
          ] as Array<[Tab, string]>).map(([key, label]) => (
            <button key={key} type="button" onClick={() => setTab(key)} className={`px-3 py-1.5 rounded-md ${tab === key ? 'bg-medical-600 text-white' : 'text-slate-600'}`}>
              {label}
            </button>
          ))}
        </div>

        {tab === 'create' && (
          <form onSubmit={handleCreateOrder} className="bg-white rounded-xl border p-5 shadow-sm space-y-4">
            <div className="max-w-md">
              <label className="block text-xs font-semibold text-slate-600 mb-1">Patient *</label>
              <Autocomplete<PatientOption>
                required
                value={patientId}
                onChange={setPatientId}
                fetchItems={(q) => apiFetch<PatientOption[]>(`/patients?search=${encodeURIComponent(q)}&limit=20`)}
                getId={(p) => p.id}
                getLabel={(p) => `${p.firstName} ${p.lastName}`}
                getSubLabel={(p) => `${p.patientCode} • ${p.phone}`}
                placeholder="Search patient by name, ID or mobile..."
              />
            </div>
            <div>
              <input placeholder="Search tests by name or code..." value={testSearch} onChange={(e) => setTestSearch(e.target.value)} className="w-full md:w-96 px-3 py-2 rounded-lg border text-sm mb-3" />
              <div className="space-y-3 max-h-96 overflow-y-auto border border-slate-100 rounded-lg p-3">
                {Array.from(testsByCategory.entries()).map(([catId, arr]) => (
                  <div key={catId}>
                    <div className="text-xs font-bold text-medical-700 uppercase mb-1.5">{categories.find((c) => c.id === catId)?.name || 'Other'}</div>
                    <div className="flex flex-wrap gap-2">
                      {arr.map((t) => (
                        <label key={t.id} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${selectedTests.includes(t.id) ? 'bg-medical-50 border-medical-200' : ''}`}>
                          <input type="checkbox" checked={selectedTests.includes(t.id)} onChange={() => toggleTest(t.id)} />
                          {t.name} ({t.code}) — {t.price !== '0' && t.price != null ? `${currency}${t.price}` : 'Not priced'}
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
            <div className="flex justify-end">
              <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Create Lab Order</button>
            </div>
          </form>
        )}

        {tab === 'orders' && (
          <div className="space-y-3">
            {orders.length === 0 && !loading && <div className="p-6 text-center text-sm text-slate-400">No lab orders.</div>}
            {orders.map((order) => (
              <div key={order.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="font-mono text-xs font-bold text-medical-700 mr-2">{order.orderNumber}</span>
                  <span className="font-semibold text-slate-900">{order.patient.firstName} {order.patient.lastName}</span>
                  <span className="text-xs text-slate-500 ml-2">({order.patient.patientCode})</span>
                  <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-slate-100 text-slate-700">{order.status}</span>
                </div>
                <button onClick={() => openDetail(order.id)} className="px-3 py-1.5 rounded-lg bg-medical-600 text-white text-xs font-semibold">
                  {detailLoading ? 'Loading...' : 'Open'}
                </button>
              </div>
            ))}
            {hasMore && (
              <div className="flex justify-center">
                <button onClick={() => loadOrders(false)} className="px-4 py-2 rounded-lg border text-sm font-semibold">Load more</button>
              </div>
            )}
          </div>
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
                        {newTest.parameters.length > 1 && (
                          <button type="button" onClick={() => setNewTest({ ...newTest, parameters: newTest.parameters.filter((_, i) => i !== idx) })} className="text-red-600 text-xs font-medium inline-flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" /> Remove</button>
                        )}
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
                      <td className="px-4 py-2">{Number(t.price) > 0 ? `${currency}${t.price}` : <span className="text-red-600 text-xs">Not priced</span>}</td>
                      <td className="px-4 py-2"><span className={`px-2 py-0.5 rounded-full text-xs ${t.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{t.isActive ? 'Active' : 'Inactive'}</span></td>
                      {hasPermission('lab:catalog_write') && <td className="px-4 py-2 text-right"><button onClick={() => toggleTestActive(t)} className="text-xs font-medium text-medical-700">{t.isActive ? 'Deactivate' : 'Activate'}</button></td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {detail && (
        <div className="fixed inset-0 z-40 flex items-start justify-center p-4 print:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setDetail(null)} />
          <div className="relative w-full max-w-2xl bg-white rounded-xl shadow-xl border border-slate-200 p-5 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3 mb-3">
              <div>
                <span className="font-mono text-xs font-bold text-medical-700 mr-2">{detail.orderNumber}</span>
                <span className="font-semibold text-slate-900">{detail.patient.firstName} {detail.patient.lastName}</span>
                <span className="text-xs text-slate-500 ml-2">({detail.patient.patientCode})</span>
                <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-slate-100 text-slate-700">{detail.status}</span>
              </div>
              <button onClick={() => setDetail(null)} className="text-slate-500 text-sm">Close</button>
            </div>

            {hasPermission('lab:sample_manage') && detail.status === 'ORDERED' && (
              <button onClick={() => collectSample(detail, detail.items[0]?.labTest.sampleType || 'Blood')} className="mb-3 inline-flex items-center gap-1 px-3 py-1.5 rounded bg-amber-50 text-amber-700 text-xs font-medium"><TestTube className="w-3.5 h-3.5" /> Collect Sample</button>
            )}
            {hasPermission('lab:order_create') && detail.status === 'ORDERED' && (
              <button onClick={() => cancelOrder(detail.id)} className="mb-3 ml-2 inline-flex items-center gap-1 px-3 py-1.5 rounded bg-red-50 text-red-700 text-xs font-medium"><XCircle className="w-3.5 h-3.5" /> Cancel</button>
            )}

            <div className="divide-y divide-slate-100">
              {detail.items.map((item) => {
                const latest = item.results[0];
                const showEnter = hasPermission('lab:result_enter') && (!latest || latest.status === 'DRAFT' || latest.status === 'REJECTED') && detail.status !== 'CANCELLED';
                const showVerify = hasPermission('lab:result_verify') && latest && (latest.status === 'PENDING_VERIFICATION' || latest.status === 'SUBMITTED');
                return (
                  <div key={item.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <div>
                      <div className="font-medium flex items-center gap-1.5"><FlaskConical className="w-3.5 h-3.5 text-medical-600" />{item.labTest.name} ({item.labTest.code})<span className="text-xs text-slate-500">[{item.status}]</span></div>
                      {latest && <div className="text-xs text-slate-600 mt-1">{latest.parameters.map((p) => `${p.labTestParameter.name}: ${p.value}`).join(' • ')}</div>}
                    </div>
                    <div className="flex items-center gap-2">
                      {showEnter && <button onClick={() => openResultEditor(item)} className="px-2.5 py-1 rounded bg-sky-50 text-sky-700 text-xs font-medium">Enter Results</button>}
                      {showVerify && <>
                        <button onClick={() => verifyResult(latest.id, 'APPROVED')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-50 text-emerald-700 text-xs font-medium"><CheckCircle className="w-3.5 h-3.5" /> Verify</button>
                        <button onClick={() => verifyResult(latest.id, 'REJECTED')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-50 text-red-700 text-xs font-medium"><XCircle className="w-3.5 h-3.5" /> Reject</button>
                      </>}
                      {latest?.status === 'APPROVED' && hasPermission('lab:catalog_read') && (
                        <button onClick={() => handlePrint(detail)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-medical-50 text-medical-700 text-xs font-medium"><Printer className="w-3.5 h-3.5" /> Print</button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-start justify-center p-4 print:hidden">
          <div className="absolute inset-0 bg-slate-900/60" onClick={() => setEditingItem(null)} />
          <div className="relative w-full max-w-lg bg-white rounded-xl shadow-xl border border-slate-200 p-5 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-slate-900">Enter Results — {editingItem.labTest.name} ({editingItem.labTest.code})</h3>
              <button onClick={() => setEditingItem(null)} className="text-xs text-slate-500">Cancel</button>
            </div>
            <div className="space-y-3">
              {editingItem.labTest.parameters.map((p) => (
                <div key={p.id}>
                  <label className="block text-xs font-medium text-slate-600 mb-1">{p.name} ({p.unit || '-'}) • Ref: {p.referenceRange || '-'}</label>
                  <input value={paramValues[p.id] || ''} onChange={(e) => setParamValues({ ...paramValues, [p.id]: e.target.value })} placeholder="Enter measured value" className="w-full px-3 py-2 rounded-lg border text-sm" />
                </div>
              ))}
              <input placeholder="Technician Notes (optional)" value={techNotes} onChange={(e) => setTechNotes(e.target.value)} className="w-full px-3 py-2 rounded-lg border text-sm" />
            </div>
            <div className="flex justify-end gap-2 mt-4">
              <button type="button" onClick={() => submitResult(false)} className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700">Save Draft</button>
              <button type="button" onClick={() => submitResult(true)} className="px-3 py-2 rounded-lg bg-medical-600 text-white text-xs font-semibold">Submit for Verification</button>
            </div>
          </div>
        </div>
      )}

      {printOrder && <LabReportPrintSheet hospital={hospital} order={printOrder} />}
    </>
  );
}