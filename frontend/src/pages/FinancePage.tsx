import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, Calculator, Download, FileText, Landmark, Receipt, TrendingUp } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { Button } from '../components/ui/Button';

type Panel = 'LAB' | 'PHARMACY' | 'RECEPTION';

type MethodBreakdown = { code: string; name: string; amount: number; count: number };

type PanelSummary = {
  panel: Panel;
  label: string;
  gross: number;
  refunds: number;
  credits: number;
  net: number;
  transactions: number;
  averageBill: number;
  byMethod: MethodBreakdown[];
};

type Summary = {
  range: { from: string; to: string; timezone: string };
  filters: { panel: string; paymentMethod: string | null };
  panels: PanelSummary[];
  overall: PanelSummary & { byMethod: MethodBreakdown[] };
  dailyTrend: Array<{ date: string; amount: number; count: number }>;
};

type TransactionItem = {
  id: string;
  receiptNumber: string;
  amount: number;
  paidAt: string;
  referenceNo: string | null;
  notes: string | null;
  method: { code: string; name: string };
  invoice: {
    id: string;
    invoiceNumber: string;
    invoiceType: string;
    status: string;
    totalAmount: number;
    paidAmount: number;
    creditedAmount: number;
    balance: number;
  };
  patient: { patientCode: string; firstName: string; lastName: string; phone: string | null };
};

type TransactionsPage = {
  items: TransactionItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

const PANEL_LABELS: Record<Panel, string> = {
  LAB: 'Laboratory',
  PHARMACY: 'Pharmacy',
  RECEPTION: 'Reception',
};

function money(n: number, symbol: string): string {
  return `${symbol}${Number(n || 0).toFixed(2)}`;
}

function DailyChart({ data, symbol }: { data: Array<{ date: string; amount: number; count: number }>; symbol: string }) {
  const width = 900;
  const height = 240;
  const pad = 34;
  const max = Math.max(1, ...data.map((d) => d.amount));
  const points = data.map((d, i) => {
    const x = data.length === 1 ? pad : pad + (i / (data.length - 1)) * (width - pad * 2);
    const y = height - pad - (d.amount / max) * (height - pad * 2);
    return { x, y, ...d };
  });
  const line = points.map((p) => `${p.x},${p.y}`).join(' ');
  const area = `${pad},${height - pad} ${line} ${width - pad},${height - pad}`;

  return (
    <div className="bg-white rounded-xl border p-4 shadow-sm">
      <div className="flex items-center justify-between mb-2">
        <h2 className="font-semibold text-slate-900">Daily collection trend</h2>
        <span className="text-xs text-slate-500">Net of refunds/credit notes</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label="Daily collection trend">
        <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke="#cbd5e1" />
        <line x1={pad} y1={pad} x2={pad} y2={height - pad} stroke="#cbd5e1" />
        <polygon points={area} fill="rgba(16,185,129,0.15)" />
        <polyline points={line} fill="none" stroke="#059669" strokeWidth="2.5" />
        {points.map((p, i) =>
          p.amount > 0 ? (
            <circle key={i} cx={p.x} cy={p.y} r="3" fill="#059669">
              <title>{`${p.date}: ${money(p.amount, symbol)} (${p.count} txns)`}</title>
            </circle>
          ) : null,
        )}
        {points.filter((_, i) => i % Math.max(1, Math.floor(points.length / 10)) === 0).map((p, i) => (
          <text key={i} x={p.x} y={height - 12} fontSize="10" fill="#64748b" textAnchor="middle">
            {p.date.slice(5)}
          </text>
        ))}
      </svg>
    </div>
  );
}

export function FinancePage() {
  const { hospital, allowedPanels } = useAuth();
  const symbol = hospital?.currencySymbol ?? '₹';
  const [from, setFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [panel, setPanel] = useState<string>('ALL');
  const [method, setMethod] = useState('');
  const [methods, setMethods] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [tx, setTx] = useState<TransactionsPage | null>(null);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMethods = useCallback(async () => {
    try {
      const data = await apiFetch<Array<{ id: string; code: string; name: string }>>('/billing/payment-methods');
      setMethods(data);
    } catch {
      // non-fatal
    }
  }, []);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ from, to });
      if (panel && panel !== 'ALL') qs.set('panel', panel);
      if (method) qs.set('paymentMethod', method);
      const data = await apiFetch<Summary>(`/finance/summary?${qs.toString()}`);
      setSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load financial summary');
    } finally {
      setLoading(false);
    }
  }, [from, to, panel, method]);

  const loadTx = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ from, to, page: String(page), pageSize: '20' });
      if (panel && panel !== 'ALL') qs.set('panel', panel);
      if (method) qs.set('paymentMethod', method);
      if (status) qs.set('status', status);
      if (search.trim()) qs.set('search', search.trim());
      const data = await apiFetch<TransactionsPage>(`/finance/transactions?${qs.toString()}`);
      setTx(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load transactions');
    }
  }, [from, to, panel, method, status, search, page]);

  useEffect(() => {
    void loadMethods();
  }, [loadMethods]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    setPage(1);
  }, [from, to, panel, method, status, search]);

  useEffect(() => {
    void loadTx();
  }, [loadTx]);

  const selectedPanel: Panel | 'ALL' =
    summary?.filters.panel === 'ALL' ? 'ALL' : ((summary?.filters.panel as Panel) ?? 'ALL');
  const showPanelFilter = (allowedPanels?.length ?? 0) > 1;

  const exportUrl = useMemo(() => {
    const qs = new URLSearchParams({ from, to });
    if (panel && panel !== 'ALL') qs.set('panel', panel);
    if (method) qs.set('paymentMethod', method);
    if (status) qs.set('status', status);
    if (search.trim()) qs.set('search', search.trim());
    return `/finance/transactions/export?${qs.toString()}`;
  }, [from, to, panel, method, status, search]);

  const drillDown = (p: Panel) => {
    setPanel(p);
  };

  const overall = summary?.overall;
  const cards = overall
    ? [
        { label: 'Net collections', value: money(overall.net, symbol), icon: TrendingUp, tone: 'emerald' },
        { label: 'Gross collected', value: money(overall.gross, symbol), icon: Landmark, tone: 'indigo' },
        { label: 'Refunds', value: `-${money(overall.refunds, symbol)}`, icon: ArrowDownLeft, tone: 'red' },
        { label: 'Credit notes', value: `-${money(overall.credits, symbol)}`, icon: FileText, tone: 'amber' },
        { label: 'Transactions', value: String(overall.transactions), icon: Receipt, tone: 'slate' },
        { label: 'Average bill', value: money(overall.averageBill, symbol), icon: Calculator, tone: 'medical' },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Financial Dashboard</h1>
          <p className="text-sm text-slate-500">
            {selectedPanel === 'ALL'
              ? 'Consolidated collections across every panel'
              : `${PANEL_LABELS[selectedPanel] ?? selectedPanel} collections only`}
            {' '}• IST date range • payments, refunds and credit notes
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs font-medium text-slate-600">From</label>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-lg border px-2 py-1.5 text-sm" />
          <label className="text-xs font-medium text-slate-600">To</label>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-lg border px-2 py-1.5 text-sm" />
          {showPanelFilter && (
            <select value={panel} onChange={(e) => setPanel(e.target.value)} className="rounded-lg border px-2 py-1.5 text-sm">
              <option value="ALL">All panels</option>
              <option value="LAB">Laboratory</option>
              <option value="PHARMACY">Pharmacy</option>
              <option value="RECEPTION">Reception</option>
            </select>
          )}
          <select value={method} onChange={(e) => setMethod(e.target.value)} className="rounded-lg border px-2 py-1.5 text-sm">
            <option value="">All modes</option>
            {methods.map((m) => (
              <option key={m.id} value={m.code}>
                {m.name}
              </option>
            ))}
          </select>
          <Button onClick={() => { setPage(1); void loadSummary(); void loadTx(); }}>Apply</Button>
          <Button variant="secondary" onClick={() => { window.location.href = exportUrl; }}>
            <Download className="w-4 h-4" /> CSV
          </Button>
        </div>
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}
      {loading && !summary && <div className="text-sm text-slate-500">Loading financial data…</div>}

      {summary && (
        <>
          {summary.panels.length > 1 && (
            <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Panel</th>
                    <th className="px-4 py-3 tnum">Gross</th>
                    <th className="px-4 py-3 tnum">Refunds</th>
                    <th className="px-4 py-3 tnum">Credits</th>
                    <th className="px-4 py-3 tnum">Net</th>
                    <th className="px-4 py-3 tnum">Transactions</th>
                    <th className="px-4 py-3 tnum">Avg bill</th>
                    <th className="px-4 py-3">Drill-down</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.panels.map((p) => (
                    <tr key={p.panel}>
                      <td className="px-4 py-3 font-medium">{p.label}</td>
                      <td className="px-4 py-3 tnum">{money(p.gross, symbol)}</td>
                      <td className="px-4 py-3 tnum text-red-700">{money(p.refunds, symbol)}</td>
                      <td className="px-4 py-3 tnum text-amber-700">{money(p.credits, symbol)}</td>
                      <td className="px-4 py-3 tnum font-semibold text-emerald-700">{money(p.net, symbol)}</td>
                      <td className="px-4 py-3 tnum">{p.transactions}</td>
                      <td className="px-4 py-3 tnum">{money(p.averageBill, symbol)}</td>
                      <td className="px-4 py-3">
                        <button className="text-xs font-semibold text-medical-700 hover:underline" onClick={() => drillDown(p.panel)}>
                          View transactions →
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
            {cards.map((c) => (
              <div key={c.label} className="bg-white rounded-xl border p-4 shadow-sm">
                <div className="flex items-center gap-2 text-slate-500 text-xs font-medium uppercase tracking-wide">
                  <c.icon className="w-4 h-4" /> {c.label}
                </div>
                <div className={`mt-2 text-xl font-bold ${c.tone === 'red' ? 'text-red-700' : c.tone === 'amber' ? 'text-amber-700' : c.tone === 'emerald' ? 'text-emerald-700' : 'text-slate-900'}`}>
                  {c.value}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <div className="xl:col-span-2">
              <DailyChart data={summary.dailyTrend} symbol={symbol} />
            </div>
            <div className="bg-white rounded-xl border p-4 shadow-sm">
              <h2 className="font-semibold text-slate-900 mb-3">Payment mode breakdown</h2>
              <div className="space-y-3">
                {(summary.overall.byMethod.length ? summary.overall.byMethod : [{ code: 'NONE', name: 'No payments', amount: 0, count: 0 }]).map((m) => {
                  const max = Math.max(1, ...summary.overall.byMethod.map((x) => x.amount));
                  return (
                    <div key={m.code}>
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium">{m.name}</span>
                        <span className="tnum text-slate-600">
                          {money(m.amount, symbol)} · {m.count}
                        </span>
                      </div>
                      <div className="mt-1 h-2 rounded bg-slate-100 overflow-hidden">
                        <div className="h-full bg-medical-600" style={{ width: `${(m.amount / max) * 100}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
            <div className="p-4 border-b flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="font-semibold text-slate-900">Transactions</h2>
                <p className="text-xs text-slate-500">
                  {tx ? `${tx.total} transaction${tx.total === 1 ? '' : 's'}` : 'Loading…'}
                  {summary.filters.paymentMethod ? ` · ${summary.filters.paymentMethod}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search receipt / invoice / patient"
                  className="rounded-lg border px-3 py-1.5 text-sm w-64"
                />
                <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border px-2 py-1.5 text-sm">
                  <option value="">All statuses</option>
                  <option value="ISSUED">ISSUED</option>
                  <option value="PARTIAL">PARTIAL</option>
                  <option value="PAID">PAID</option>
                  <option value="VOID">VOID</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Receipt</th>
                    <th className="px-4 py-3">Invoice</th>
                    <th className="px-4 py-3">Panel</th>
                    <th className="px-4 py-3">Patient</th>
                    <th className="px-4 py-3">Mode</th>
                    <th className="px-4 py-3 tnum">Amount</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tx?.items.map((t) => (
                    <tr key={t.id}>
                      <td className="px-4 py-3 whitespace-nowrap">{new Date(t.paidAt).toLocaleString()}</td>
                      <td className="px-4 py-3 font-mono text-xs">{t.receiptNumber}</td>
                      <td className="px-4 py-3 font-mono text-xs">{t.invoice.invoiceNumber}</td>
                      <td className="px-4 py-3">{t.invoice.invoiceType}</td>
                      <td className="px-4 py-3">
                        {t.patient.firstName} {t.patient.lastName} ({t.patient.patientCode})
                      </td>
                      <td className="px-4 py-3">{t.method.name}</td>
                      <td className="px-4 py-3 tnum font-semibold">{money(t.amount, symbol)}</td>
                      <td className="px-4 py-3">{t.invoice.status}</td>
                    </tr>
                  ))}
                  {tx && tx.items.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                        No transactions for the selected filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="p-4 border-t flex items-center justify-between text-sm">
              <span className="text-slate-500">
                Page {tx?.page ?? 1} of {tx?.totalPages ?? 1}
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" disabled={!tx || tx.page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  Previous
                </Button>
                <Button variant="secondary" disabled={!tx || tx.page >= tx.totalPages} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}