import React, { useEffect, useState } from 'react';
import { CheckCircle, FlaskConical, Plus, Printer, TestTube, XCircle } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { LabReportPrintSheet, LabPrintOrder } from '../components/LabReportPrintSheet';

interface LabTest {
  id: string;
  code: string;
  name: string;
  sampleType: string;
  price: string;
  parameters: Array<{ id: string; name: string; unit: string | null; referenceRange: string | null }>;
}

interface LabCategory {
  id: string;
  code: string;
  name: string;
}

interface LabOrder {
  id: string;
  orderNumber: string;
  status: string;
  orderedAt: string;
  patient: { firstName: string; lastName: string; patientCode: string };
  samples: Array<{ id: string; sampleCode: string; status: string }>;
  items: Array<{
    id: string;
    status: string;
    labTest: LabTest;
    results: Array<{
      id: string;
      status: string;
      technicianNotes: string | null;
      parameters: Array<{ value: string; abnormalFlag: string | null; labTestParameter: { name: string } }>;
      verifications: Array<{ decision: string; comments: string | null; verifiedAt: string }>;
    }>;
  }>;
}

export function LaboratoryPage() {
  const { hasPermission, hospital } = useAuth();
  const [orders, setOrders] = useState<LabOrder[]>([]);
  const [tests, setTests] = useState<LabTest[]>([]);
  const [categories, setCategories] = useState<LabCategory[]>([]);
  const [patients, setPatients] = useState<Array<{ id: string; patientCode: string; firstName: string; lastName: string }>>([]);

  const [showOrder, setShowOrder] = useState(false);
  const [showCatalogForm, setShowCatalogForm] = useState(false);
  const [patientId, setPatientId] = useState('');
  const [selectedTests, setSelectedTests] = useState<string[]>([]);

  // Inline result entry state
  const [editingItem, setEditingItem] = useState<LabOrder['items'][0] | null>(null);
  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [techNotes, setTechNotes] = useState('');

  // New lab test form
  const [newTest, setNewTest] = useState({
    categoryId: '',
    code: '',
    name: '',
    sampleType: 'Serum',
    price: '',
    paramName: '',
    paramUnit: '',
    paramRef: '',
  });

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [printOrder, setPrintOrder] = useState<LabPrintOrder | null>(null);

  const loadAll = async () => {
    setLoading(true);
    const results = await Promise.allSettled([
      apiFetch<LabOrder[]>('/laboratory/orders'),
      apiFetch<LabTest[]>('/laboratory/tests'),
      apiFetch<LabCategory[]>('/laboratory/categories'),
      apiFetch<typeof patients>('/patients'),
    ]);
    const [o, t, c, p] = results;
    if (o.status === 'fulfilled') setOrders(o.value);
    if (t.status === 'fulfilled') setTests(t.value);
    if (c.status === 'fulfilled') {
      setCategories(c.value);
      if (c.value.length > 0) {
        setNewTest((prev) => (prev.categoryId ? prev : { ...prev, categoryId: c.value[0].id }));
      }
    }
    if (p.status === 'fulfilled') setPatients(p.value);
    const failed = results.find((r) => r.status === 'rejected');
    if (failed && failed.status === 'rejected') {
      setError(failed.reason instanceof Error ? failed.reason.message : 'Failed to load laboratory data');
    } else {
      setError(null);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/laboratory/orders', {
        method: 'POST',
        body: JSON.stringify({ patientId, testIds: selectedTests }),
      });
      setShowOrder(false);
      setSelectedTests([]);
      await loadAll();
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
          parameters: [
            {
              name: newTest.paramName,
              unit: newTest.paramUnit || undefined,
              referenceRange: newTest.paramRef || undefined,
            },
          ],
        }),
      });
      setShowCatalogForm(false);
      setNewTest({ ...newTest, code: '', name: '', price: '', paramName: '', paramUnit: '', paramRef: '' });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create lab test');
    }
  };

  const collectSample = async (orderId: string, sampleType: string) => {
    setError(null);
    try {
      await apiFetch('/laboratory/samples', {
        method: 'POST',
        body: JSON.stringify({ labOrderId: orderId, sampleType }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to collect sample');
    }
  };

  const cancelOrder = async (orderId: string) => {
    setError(null);
    try {
      await apiFetch(`/laboratory/orders/${orderId}/cancel`, { method: 'PATCH' });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel order');
    }
  };

  const openResultEditor = (item: LabOrder['items'][0]) => {
    setEditingItem(item);
    const initial: Record<string, string> = {};
    for (const p of item.labTest.parameters) {
      initial[p.id] = '';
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
          parameters: editingItem.labTest.parameters.map((p) => ({
            labTestParameterId: p.id,
            value: paramValues[p.id] || '',
          })),
        }),
      });
      setEditingItem(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save results');
    }
  };

  const verifyResult = async (resultId: string, decision: 'APPROVED' | 'REJECTED') => {
    setError(null);
    const comments =
      decision === 'REJECTED'
        ? window.prompt('Reason for rejection / correction request:') || 'Correction required'
        : 'Verified by Lab Admin';
    try {
      await apiFetch(`/laboratory/results/${resultId}/verify`, {
        method: 'POST',
        body: JSON.stringify({ decision, comments }),
      });
      await loadAll();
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Laboratory Management</h1>
          <p className="text-sm text-slate-500">
            Orders, sample tracking, result entry, independent verification, and PDF reports
          </p>
        </div>
        <div className="flex gap-2">
          {hasPermission('lab:catalog_write') && (
            <button
              onClick={() => setShowCatalogForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
            >
              <Plus className="w-4 h-4" /> Add Lab Test
            </button>
          )}
          {hasPermission('lab:order_create') && (
            <button
              onClick={() => setShowOrder((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold"
            >
              <Plus className="w-4 h-4" /> New Lab Order
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {loading && (
        <div className="p-8 text-center text-sm text-slate-400">Loading laboratory data...</div>
      )}

      {showCatalogForm && (
        <form onSubmit={handleCreateTest} className="bg-white rounded-xl border p-5 shadow-sm grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="md:col-span-4 font-semibold text-sm text-slate-800">Add Laboratory Test to Catalog</div>
          <select required value={newTest.categoryId} onChange={(e) => setNewTest({ ...newTest, categoryId: e.target.value })} className="px-3 py-2 rounded-lg border text-sm bg-white">
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input required placeholder="Test Code (e.g. LFT) *" value={newTest.code} onChange={(e) => setNewTest({ ...newTest, code: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input required placeholder="Test Name *" value={newTest.name} onChange={(e) => setNewTest({ ...newTest, name: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input required type="number" min="0" placeholder="Price *" value={newTest.price} onChange={(e) => setNewTest({ ...newTest, price: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input required placeholder="Sample Type *" value={newTest.sampleType} onChange={(e) => setNewTest({ ...newTest, sampleType: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input required placeholder="Primary Parameter *" value={newTest.paramName} onChange={(e) => setNewTest({ ...newTest, paramName: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input placeholder="Unit (e.g. mg/dL)" value={newTest.paramUnit} onChange={(e) => setNewTest({ ...newTest, paramUnit: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <input placeholder="Reference Range" value={newTest.paramRef} onChange={(e) => setNewTest({ ...newTest, paramRef: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
          <div className="md:col-span-4 flex gap-2">
            <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Save Test</button>
            <button type="button" onClick={() => setShowCatalogForm(false)} className="px-4 py-2 rounded-lg border text-sm">Cancel</button>
          </div>
        </form>
      )}

      {showOrder && (
        <form onSubmit={handleCreateOrder} className="bg-white rounded-xl border p-5 shadow-sm space-y-4">
          <select required value={patientId} onChange={(e) => setPatientId(e.target.value)} className="w-full md:w-80 px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Select Patient *</option>
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.firstName} {p.lastName} ({p.patientCode})
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-2">
            {tests.map((t) => (
              <label key={t.id} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedTests.includes(t.id)}
                  onChange={(e) =>
                    setSelectedTests((prev) =>
                      e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id),
                    )
                  }
                />
                {t.name} ({t.code})
              </label>
            ))}
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
            Create Lab Order
          </button>
        </form>
      )}

      {editingItem && (
        <div className="bg-white rounded-xl border border-medical-300 p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-slate-900">
              Enter Results — {editingItem.labTest.name} ({editingItem.labTest.code})
            </h3>
            <button onClick={() => setEditingItem(null)} className="text-xs text-slate-500 hover:text-slate-800">
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {editingItem.labTest.parameters.map((p) => (
              <div key={p.id}>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {p.name} ({p.unit || '-'}) • Ref: {p.referenceRange || '-'}
                </label>
                <input
                  required
                  value={paramValues[p.id] || ''}
                  onChange={(e) => setParamValues({ ...paramValues, [p.id]: e.target.value })}
                  placeholder="Enter measured value"
                  className="w-full px-3 py-1.5 rounded-lg border text-sm"
                />
              </div>
            ))}
          </div>
          <input
            placeholder="Technician Notes (optional)"
            value={techNotes}
            onChange={(e) => setTechNotes(e.target.value)}
            className="w-full px-3 py-1.5 rounded-lg border text-sm"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => submitResult(false)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Save Draft
            </button>
            <button
              type="button"
              onClick={() => submitResult(true)}
              className="px-3 py-1.5 rounded-lg bg-medical-600 text-white text-xs font-semibold"
            >
              Submit for Verification
            </button>
          </div>
        </div>
      )}

      <div className="space-y-4">
        {orders.map((order) => (
          <div key={order.id} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <div>
                <span className="font-mono text-xs font-bold text-medical-700 mr-2">{order.orderNumber}</span>
                <span className="font-semibold text-slate-900">
                  {order.patient.firstName} {order.patient.lastName}
                </span>
                <span className="text-xs text-slate-500 ml-2">({order.patient.patientCode})</span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                  {order.status}
                </span>
                {hasPermission('lab:sample_manage') && order.status === 'ORDERED' && (
                  <button
                    onClick={() => collectSample(order.id, order.items[0]?.labTest.sampleType || 'Blood')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-50 text-amber-700 text-xs font-medium hover:bg-amber-100"
                  >
                    <TestTube className="w-3.5 h-3.5" /> Collect Sample
                  </button>
                )}
                {hasPermission('lab:order_create') && order.status === 'ORDERED' && (
                  <button
                    onClick={() => cancelOrder(order.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-50 text-red-700 text-xs font-medium hover:bg-red-100"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Cancel
                  </button>
                )}
                {(order.status === 'VERIFIED' || order.status === 'COMPLETED' || hasPermission('lab:result_verify')) && (
                  <button
                    onClick={() => handlePrint(order)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-medical-50 text-medical-700 text-xs font-medium hover:bg-medical-100"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print Report
                  </button>
                )}
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {order.items.map((item) => {
                const latest = item.results[0];
                const lastVer = latest?.verifications?.[0];
                return (
                  <div key={item.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <div>
                      <div className="font-medium flex items-center gap-1.5">
                        <FlaskConical className="w-3.5 h-3.5 text-medical-600" />
                        {item.labTest.name} ({item.labTest.code})
                        <span className="text-xs text-slate-500">[{item.status}]</span>
                      </div>
                      {latest && (
                        <div className="text-xs text-slate-600 mt-1">
                          {latest.parameters.map((p) => `${p.labTestParameter.name}: ${p.value} (${p.abnormalFlag})`).join(' • ')}
                          {lastVer?.comments && (
                            <span className="ml-2 text-amber-700 font-medium">
                              ({lastVer.decision}: {lastVer.comments})
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {hasPermission('lab:result_enter') &&
                        (!latest || latest.status === 'DRAFT' || latest.status === 'REJECTED') &&
                        order.status !== 'CANCELLED' && (
                          <button
                            onClick={() => openResultEditor(item)}
                            className="px-2.5 py-1 rounded bg-sky-50 text-sky-700 text-xs font-medium hover:bg-sky-100"
                          >
                            {latest?.status === 'REJECTED' ? 'Re-enter Results' : 'Enter Results'}
                          </button>
                        )}
                      {hasPermission('lab:result_verify') &&
                        latest &&
                        (latest.status === 'PENDING_VERIFICATION' || latest.status === 'SUBMITTED') && (
                          <>
                            <button
                              onClick={() => verifyResult(latest.id, 'APPROVED')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-50 text-emerald-700 text-xs font-medium hover:bg-emerald-100"
                            >
                              <CheckCircle className="w-3.5 h-3.5" /> Verify
                            </button>
                            <button
                              onClick={() => verifyResult(latest.id, 'REJECTED')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-50 text-red-700 text-xs font-medium hover:bg-red-100"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Reject
                            </button>
                          </>
                        )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
    {printOrder && <LabReportPrintSheet hospital={hospital} order={printOrder} />}
    </>
  );
}
