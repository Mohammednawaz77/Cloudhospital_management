import React, { useEffect, useState } from 'react';
import { CheckCircle, Download, FlaskConical, Plus, TestTube } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';

interface LabTest {
  id: string;
  code: string;
  name: string;
  sampleType: string;
  price: string;
  parameters: Array<{ id: string; name: string; unit: string | null; referenceRange: string | null }>;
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
    results: Array<{ id: string; status: string; parameters: Array<{ value: string; abnormalFlag: string | null; labTestParameter: { name: string } }> }>;
  }>;
}

export function LaboratoryPage() {
  const { hasPermission } = useAuth();
  const [orders, setOrders] = useState<LabOrder[]>([]);
  const [tests, setTests] = useState<LabTest[]>([]);
  const [patients, setPatients] = useState<Array<{ id: string; patientCode: string; firstName: string; lastName: string }>>([]);
  const [showOrder, setShowOrder] = useState(false);
  const [patientId, setPatientId] = useState('');
  const [selectedTests, setSelectedTests] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    const [o, t, p] = await Promise.all([
      apiFetch<LabOrder[]>('/laboratory/orders'),
      apiFetch<LabTest[]>('/laboratory/tests'),
      apiFetch<typeof patients>('/patients'),
    ]);
    setOrders(o);
    setTests(t);
    setPatients(p);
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

  const collectSample = async (orderId: string, sampleType: string) => {
    await apiFetch('/laboratory/samples', {
      method: 'POST',
      body: JSON.stringify({ labOrderId: orderId, sampleType }),
    });
    await loadAll();
  };

  const enterResult = async (item: LabOrder['items'][0]) => {
    const paramValues: Array<{ labTestParameterId: string; value: string }> = [];
    for (const p of item.labTest.parameters) {
      const val = window.prompt(`Enter ${p.name} (${p.unit || ''}, Ref: ${p.referenceRange || '-'}):`);
      if (val === null) return;
      paramValues.push({ labTestParameterId: p.id, value: val });
    }
    await apiFetch('/laboratory/results', {
      method: 'POST',
      body: JSON.stringify({ labOrderItemId: item.id, submit: true, parameters: paramValues }),
    });
    await loadAll();
  };

  const verifyResult = async (resultId: string) => {
    await apiFetch(`/laboratory/results/${resultId}/verify`, {
      method: 'POST',
      body: JSON.stringify({ decision: 'APPROVED', comments: 'Verified by Lab Admin' }),
    });
    await loadAll();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Laboratory Management</h1>
          <p className="text-sm text-slate-500">Orders, sample collection, result entry, verification, and PDF reports</p>
        </div>
        {hasPermission('lab:order_create') && (
          <button onClick={() => setShowOrder((v) => !v)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">
            <Plus className="w-4 h-4" /> New Lab Order
          </button>
        )}
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}

      {showOrder && (
        <form onSubmit={handleCreateOrder} className="bg-white rounded-xl border p-5 shadow-sm space-y-4">
          <select required value={patientId} onChange={(e) => setPatientId(e.target.value)} className="w-full md:w-80 px-3 py-2 rounded-lg border text-sm bg-white">
            <option value="">Select Patient *</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName} ({p.patientCode})</option>)}
          </select>
          <div className="flex flex-wrap gap-2">
            {tests.map((t) => (
              <label key={t.id} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedTests.includes(t.id)}
                  onChange={(e) =>
                    setSelectedTests((prev) => (e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)))
                  }
                />
                {t.name} (₹{t.price})
              </label>
            ))}
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-medical-600 text-white text-sm font-semibold">Create Lab Order</button>
        </form>
      )}

      <div className="space-y-4">
        {orders.map((order) => (
          <div key={order.id} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-mono text-xs font-bold text-medical-700 mr-2">{order.orderNumber}</span>
                <span className="font-semibold text-slate-900">{order.patient.firstName} {order.patient.lastName}</span>
                <span className="text-xs text-slate-500 ml-2">({order.patient.patientCode})</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">{order.status}</span>
                {order.samples.length === 0 && hasPermission('lab:sample_manage') && (
                  <button onClick={() => collectSample(order.id, order.items[0]?.labTest.sampleType || 'Blood')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-50 text-sky-700 text-xs font-medium">
                    <TestTube className="w-3.5 h-3.5" /> Collect Sample
                  </button>
                )}
                <a href={`/api/v1/laboratory/orders/${order.id}/report.pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-medical-50 text-medical-700 text-xs font-medium">
                  <Download className="w-3.5 h-3.5" /> Report PDF
                </a>
              </div>
            </div>

            <div className="divide-y divide-slate-100 border-t pt-2">
              {order.items.map((item) => {
                const latest = item.results[0];
                return (
                  <div key={item.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <div className="flex items-center gap-2">
                      <FlaskConical className="w-4 h-4 text-slate-400" />
                      <span className="font-medium">{item.labTest.name}</span>
                      <span className="text-xs text-slate-500">({item.status})</span>
                      {latest && (
                        <span className="text-xs text-slate-600">
                          [{latest.parameters.map((p) => `${p.labTestParameter.name}: ${p.value} (${p.abnormalFlag})`).join(', ')}]
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {(!latest || latest.status !== 'VERIFIED') && hasPermission('lab:result_enter') && (
                        <button onClick={() => enterResult(item)} className="px-2.5 py-1 rounded border text-xs font-medium hover:bg-slate-50">
                          Enter Results
                        </button>
                      )}
                      {latest && latest.status === 'SUBMITTED' && hasPermission('lab:result_verify') && (
                        <button onClick={() => verifyResult(latest.id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-medium">
                          <CheckCircle className="w-3.5 h-3.5" /> Verify & Finalize
                        </button>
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
  );
}
