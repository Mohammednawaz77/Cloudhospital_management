import React, { useEffect, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { apiFetch } from '../services/api';
import { DollarSign, Download, FileSpreadsheet, CreditCard, Users, Building2, Activity, Receipt, ArrowUpRight, ArrowDownRight, Minus, Plus, X } from 'lucide-react';

interface FinancialDashboardData {
  period: string;
  dateRange: { start: string; end: string };
  overall: {
    cash: number;
    upi: number;
    card: number;
    other: number;
    gross: number;
    refunds: number;
    net: number;
    receiptCount: number;
    refundCount: number;
  };
  bySource: Record<string, { cash: number; upi: number; card: number; other: number; net: number; count: number }>;
  byStaff: Array<{ staffId: string; name: string; cash: number; upi: number; card: number; other: number; net: number; count: number }>;
  transactions: Array<{
    id: string;
    type: 'receipt' | 'refund';
    source: string;
    receiptNumber?: string;
    refundNumber?: string;
    amount: number;
    paymentMethod?: string;
    paymentMethodCode?: string;
    staffId: string;
    staffName: string;
    timestamp: string;
    invoiceId: string;
    invoiceNumber: string | null;
    referenceNo: string | null;
    reason?: string;
  }>;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    invoiceType: string;
    totalAmount: number;
    discount: number;
    taxAmount: number;
    paidAmount: number;
    status: string;
    issuedAt: string;
    balance: number;
  }>;
  summary: {
    pendingDues: number;
    discountsGiven: number;
    taxCollected: number;
    totalInvoices: number;
    paidInvoices: number;
    partialInvoices: number;
    voidInvoices: number;
  };
}

const PERIODS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'this_week', label: 'This Week' },
  { value: 'this_month', label: 'This Month' },
  { value: 'custom', label: 'Custom Range' },
];

const SOURCE_LABELS: Record<string, string> = {
  RECEPTION: 'Reception',
  PHARMACY: 'Pharmacy',
  LAB: 'Laboratory',
  IPD: 'IPD',
  OTHER: 'Other',
};

function formatCurrency(amount: number, symbol: string): string {
  return `${symbol}${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
}

export function FinancialDashboardPage() {
  const { hasPermission, hospital } = useAuth();
  const currencySymbol = hospital.currencySymbol || '₹';
  const [period, setPeriod] = useState('today');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [data, setData] = useState<FinancialDashboardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showTransactionModal, setShowTransactionModal] = useState<{ type: 'receipt' | 'refund'; id: string } | null>(null);
  const [transactionDetail, setTransactionDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    fetchData();
  }, [period, customStart, customEnd]);

  const fetchData = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ period });
      if (period === 'custom') {
        params.append('customStart', customStart);
        params.append('customEnd', customEnd);
      }
      const response = await apiFetch<FinancialDashboardData>(`/financial-dashboard/collections?${params.toString()}`);
      setData(response);
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'Failed to load financial data');
    } finally {
      setLoading(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      const params = new URLSearchParams({ period });
      if (period === 'custom') {
        params.append('customStart', customStart);
        params.append('customEnd', customEnd);
      }
      const apiBase = import.meta.env.VITE_API_URL || '/api/v1';
      const response = await fetch(`${apiBase}/financial-dashboard/export/csv?${params.toString()}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('access_token')}` },
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Export failed');
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `collections_${period}_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      alert('Export failed: ' + err.message);
    }
  };

  const handleTransactionClick = async (tx: FinancialDashboardData['transactions'][0]) => {
    setDetailLoading(true);
    try {
      const response = await apiFetch(`/financial-dashboard/transaction/${tx.type}/${tx.id}`);
      setTransactionDetail(response);
      setShowTransactionModal({ type: tx.type, id: tx.id });
    } catch (err: any) {
      alert('Failed to load transaction details: ' + err.message);
    } finally {
      setDetailLoading(false);
    }
  };

  if (!hasPermission('reports:read')) {
    return (
      <div className="bg-white rounded-xl border border-red-200 p-6 max-w-lg">
        <h2 className="text-lg font-bold text-red-700">Access Denied (403)</h2>
        <p className="text-sm text-slate-600 mt-1">
          Your role does not have permission (reports:read) to access this module.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <DollarSign className="w-6 h-6 text-medical-600" />
            Financial Dashboard
          </h1>
          <p className="text-sm text-slate-500">Collections overview and transaction analysis</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleExportCsv}
            disabled={loading || !data}
            className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 text-sm font-medium disabled:opacity-50 flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4">
        <div className="flex flex-wrap items-center gap-4">
          <label className="text-sm font-medium text-slate-700">Period:</label>
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-primary-500 focus:border-transparent"
          >
            {PERIODS.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>
          {period === 'custom' && (
            <>
              <label className="text-sm font-medium text-slate-700">From:</label>
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              />
              <label className="text-sm font-medium text-slate-700">To:</label>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              />
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm flex items-center gap-2">
          <X className="w-4 h-4" />
          {error}
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <StatCard title="Gross Collections" value={data.overall.gross} symbol={currencySymbol} color="blue" />
            <StatCard title="Refunds" value={data.overall.refunds} symbol={currencySymbol} color="red" />
            <StatCard title="Net Collections" value={data.overall.net} symbol={currencySymbol} color="green" isPositive={data.overall.net >= 0} />
            <StatCard title="Receipts" value={data.overall.receiptCount} symbol={currencySymbol} color="purple" noCurrency />
            <StatCard title="Refunds" value={data.overall.refundCount} symbol={currencySymbol} color="orange" noCurrency />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
                <h3 className="font-semibold text-slate-900 flex items-center gap-2">
                  <Building2 className="w-4 h-4" />
                  By Source
                </h3>
              </div>
              <div className="p-4 space-y-3">
                {Object.entries(data.bySource).map(([source, vals]) => (
                  <SourceCard key={source} source={source} values={vals} symbol={currencySymbol} />
                ))}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
                <h3 className="font-semibold text-slate-900 flex items-center gap-2">
                  <CreditCard className="w-4 h-4" />
                  Payment Mode Breakdown
                </h3>
              </div>
              <div className="p-4">
                <PaymentModeChart overall={data.overall} symbol={currencySymbol} />
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
              <h3 className="font-semibold text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4" />
                By Staff
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium text-slate-700">Staff</th>
                    <th className="px-3 py-2 text-right font-medium text-slate-700">Cash</th>
                    <th className="px-3 py-2 text-right font-medium text-slate-700">UPI</th>
                    <th className="px-3 py-2 text-right font-medium text-slate-700">Card</th>
                    <th className="px-3 py-2 text-right font-medium text-slate-700">Other</th>
                    <th className="px-3 py-2 text-right font-medium text-slate-700">Net</th>
                    <th className="px-3 py-2 text-center font-medium text-slate-700">Count</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byStaff.map((staff) => (
                    <tr key={staff.staffId} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="px-3 py-2 text-slate-900 font-medium">{staff.name}</td>
                      <td className="px-3 py-2 text-right text-slate-600">{formatCurrency(staff.cash, currencySymbol)}</td>
                      <td className="px-3 py-2 text-right text-slate-600">{formatCurrency(staff.upi, currencySymbol)}</td>
                      <td className="px-3 py-2 text-right text-slate-600">{formatCurrency(staff.card, currencySymbol)}</td>
                      <td className="px-3 py-2 text-right text-slate-600">{formatCurrency(staff.other, currencySymbol)}</td>
                      <td className="px-3 py-2 text-right font-medium text-slate-900">{formatCurrency(staff.net, currencySymbol)}</td>
                      <td className="px-3 py-2 text-center text-slate-500">{staff.count}</td>
                    </tr>
                  ))}
                  {data.byStaff.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-3 py-8 text-center text-slate-400">No staff transactions in this period</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <h3 className="font-semibold text-slate-900 flex items-center gap-2">
                <Receipt className="w-4 h-4" />
                Transactions
              </h3>
              <span className="text-sm text-slate-500">{data.transactions.length} transactions</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium text-slate-700">Date & Time</th>
                    <th className="px-3 py-2 text-left font-medium text-slate-700">Type</th>
                    <th className="px-3 py-2 text-left font-medium text-slate-700">Source</th>
                    <th className="px-3 py-2 text-left font-medium text-slate-700">Number</th>
                    <th className="px-3 py-2 text-right font-medium text-slate-700">Amount</th>
                    <th className="px-3 py-2 text-left font-medium text-slate-700">Mode</th>
                    <th className="px-3 py-2 text-left font-medium text-slate-700">Staff</th>
                    <th className="px-3 py-2 text-left font-medium text-slate-700">Invoice</th>
                    <th className="px-3 py-2 text-left font-medium text-slate-700">Reference</th>
                  </tr>
                </thead>
                <tbody>
                  {data.transactions.map((tx) => (
                    <tr
                      key={tx.id}
                      className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer"
                      onClick={() => handleTransactionClick(tx)}
                    >
                      <td className="px-3 py-2 text-slate-600">{formatDateTime(tx.timestamp)}</td>
                      <td className="px-3 py-2">
                        <span className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${
                          tx.type === 'receipt' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                        }`}>
                          {tx.type === 'receipt' ? 'Receipt' : 'Refund'}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-600">{SOURCE_LABELS[tx.source] || tx.source}</td>
                      <td className="px-3 py-2 text-slate-900 font-mono text-xs">
                        {tx.type === 'receipt' ? tx.receiptNumber : tx.refundNumber}
                      </td>
                      <td className="px-3 py-2 text-right font-medium text-slate-900">
                        {formatCurrency(tx.amount, currencySymbol)}
                      </td>
                      <td className="px-3 py-2 text-slate-500">{tx.paymentMethod || 'REFUND'}</td>
                      <td className="px-3 py-2 text-slate-600">{tx.staffName}</td>
                      <td className="px-3 py-2 text-slate-500 font-mono text-xs">{tx.invoiceNumber || '-'}</td>
                      <td className="px-3 py-2 text-slate-500 text-xs">{tx.referenceNo || '-'}</td>
                    </tr>
                  ))}
                  {data.transactions.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-3 py-8 text-center text-slate-400">No transactions in this period</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <h3 className="font-semibold text-slate-900 flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4" />
                Invoices Summary
              </h3>
              <div className="flex gap-4 text-sm text-slate-600">
                <span>Total: {data.summary.totalInvoices}</span>
                <span className="text-green-600">Paid: {data.summary.paidInvoices}</span>
                <span className="text-yellow-600">Partial: {data.summary.partialInvoices}</span>
                <span className="text-red-600">Void: {data.summary.voidInvoices}</span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium text-slate-700">Invoice #</th>
                    <th className="px-3 py-2 text-left font-medium text-slate-700">Type</th>
                    <th className="px-3 py-2 text-right font-medium text-slate-700">Total</th>
                    <th className="px-3 py-2 text-right font-medium text-slate-700">Discount</th>
                    <th className="px-3 py-2 text-right font-medium text-slate-700">Tax</th>
                    <th className="px-3 py-2 text-right font-medium text-slate-700">Paid</th>
                    <th className="px-3 py-2 text-right font-medium text-slate-700">Balance</th>
                    <th className="px-3 py-2 text-left font-medium text-slate-700">Status</th>
                    <th className="px-3 py-2 text-left font-medium text-slate-700">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {data.invoices.map((inv) => (
                    <tr key={inv.id} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="px-3 py-2 text-slate-900 font-mono text-xs">{inv.invoiceNumber}</td>
                      <td className="px-3 py-2 text-slate-600">{inv.invoiceType}</td>
                      <td className="px-3 py-2 text-right text-slate-600">{formatCurrency(inv.totalAmount, currencySymbol)}</td>
                      <td className="px-3 py-2 text-right text-slate-600">{formatCurrency(inv.discount, currencySymbol)}</td>
                      <td className="px-3 py-2 text-right text-slate-600">{formatCurrency(inv.taxAmount, currencySymbol)}</td>
                      <td className="px-3 py-2 text-right text-slate-600">{formatCurrency(inv.paidAmount, currencySymbol)}</td>
                      <td className="px-3 py-2 text-right font-medium text-red-600">{formatCurrency(inv.balance, currencySymbol)}</td>
                      <td className="px-3 py-2">
                        <span className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${
                          inv.status === 'PAID' ? 'bg-green-100 text-green-700' :
                          inv.status === 'PARTIAL' ? 'bg-yellow-100 text-yellow-700' :
                          'bg-red-100 text-red-700'
                        }`}>
                          {inv.status}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-500">{formatDateTime(inv.issuedAt)}</td>
                    </tr>
                  ))}
                  {data.invoices.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-3 py-8 text-center text-slate-400">No invoices in this period</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {showTransactionModal && transactionDetail && (
        <TransactionDetailModal
          transaction={transactionDetail}
          type={showTransactionModal.type}
          onClose={() => {
            setShowTransactionModal(null);
            setTransactionDetail(null);
          }}
          loading={detailLoading}
          currencySymbol={currencySymbol}
        />
      )}
    </div>
  );
}

function StatCard({ title, value, symbol, color, isPositive = true, noCurrency = false }: {
  title: string;
  value: number;
  symbol: string;
  color: string;
  isPositive?: boolean;
  noCurrency?: boolean;
}) {
  const colors: Record<string, string> = {
    blue: 'bg-blue-50 text-blue-700 border-blue-200',
    green: 'bg-green-50 text-green-700 border-green-200',
    red: 'bg-red-50 text-red-700 border-red-200',
    purple: 'bg-purple-50 text-purple-700 border-purple-200',
    orange: 'bg-orange-50 text-orange-700 border-orange-200',
  };
  return (
    <div className={`rounded-xl border p-4 ${colors[color]}`}>
      <p className="text-xs font-medium uppercase tracking-wide mb-1">{title}</p>
      <p className={`text-2xl font-bold ${isPositive ? '' : 'text-red-600'}`}>
        {noCurrency ? value.toLocaleString() : formatCurrency(value, symbol)}
      </p>
    </div>
  );
}

function SourceCard({ source, values, symbol }: { source: string; values: { cash: number; upi: number; card: number; other: number; net: number; count: number }; symbol: string }) {
  return (
    <div className="bg-slate-50 rounded-lg p-3 border border-slate-100">
      <div className="flex justify-between items-center mb-2">
        <span className="font-medium text-slate-900">{SOURCE_LABELS[source] || source}</span>
        <span className="text-sm text-slate-500">{values.count} txns</span>
      </div>
      <div className="grid grid-cols-4 gap-2 text-xs">
        <div className="text-green-700 font-medium">Cash: {formatCurrency(values.cash, symbol)}</div>
        <div className="text-blue-700 font-medium">UPI: {formatCurrency(values.upi, symbol)}</div>
        <div className="text-purple-700 font-medium">Card: {formatCurrency(values.card, symbol)}</div>
        <div className="text-slate-700 font-medium">Other: {formatCurrency(values.other, symbol)}</div>
      </div>
      <div className="mt-2 pt-2 border-t border-slate-200 text-right text-sm font-semibold text-slate-900">
        Net: {formatCurrency(values.net, symbol)}
      </div>
    </div>
  );
}

function PaymentModeChart({ overall, symbol }: { overall: FinancialDashboardData['overall']; symbol: string }) {
  const total = overall.cash + overall.upi + overall.card + overall.other;
  if (total === 0) {
    return <div className="text-center text-slate-400 py-8">No payment data</div>;
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <div className="w-8 h-2 bg-green-500 rounded" />
        <span className="text-sm text-slate-700">Cash</span>
        <span className="text-sm font-medium text-slate-900 ml-auto">{formatCurrency(overall.cash, symbol)}</span>
        <span className="text-xs text-slate-500 w-12 text-right">{((overall.cash / total) * 100).toFixed(1)}%</span>
      </div>
      <div className="flex items-center gap-2">
        <div className="w-8 h-2 bg-blue-500 rounded" />
        <span className="text-sm text-slate-700">UPI</span>
        <span className="text-sm font-medium text-slate-900 ml-auto">{formatCurrency(overall.upi, symbol)}</span>
        <span className="text-xs text-slate-500 w-12 text-right">{((overall.upi / total) * 100).toFixed(1)}%</span>
      </div>
      <div className="flex items-center gap-2">
        <div className="w-8 h-2 bg-purple-500 rounded" />
        <span className="text-sm text-slate-700">Card</span>
        <span className="text-sm font-medium text-slate-900 ml-auto">{formatCurrency(overall.card, symbol)}</span>
        <span className="text-xs text-slate-500 w-12 text-right">{((overall.card / total) * 100).toFixed(1)}%</span>
      </div>
      <div className="flex items-center gap-2">
        <div className="w-8 h-2 bg-slate-400 rounded" />
        <span className="text-sm text-slate-700">Other</span>
        <span className="text-sm font-medium text-slate-900 ml-auto">{formatCurrency(overall.other, symbol)}</span>
        <span className="text-xs text-slate-500 w-12 text-right">{((overall.other / total) * 100).toFixed(1)}%</span>
      </div>
    </div>
  );
}

function TransactionDetailModal({ transaction, type, onClose, loading, currencySymbol }: {
  transaction: any;
  type: 'receipt' | 'refund';
  onClose: () => void;
  loading: boolean;
  currencySymbol: string;
}) {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
      <div className="bg-white rounded-xl max-w-3xl w-full max-h-[80vh] overflow-auto">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 sticky top-0 bg-white z-10">
          <h3 className="font-semibold text-slate-900">
            {type === 'receipt' ? 'Receipt' : 'Refund'} Details
          </h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 text-xl leading-none">×</button>
        </div>
        <div className="p-4">
          {loading ? (
            <div className="text-center text-slate-400 py-8">Loading...</div>
          ) : (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <dt className="text-slate-500">Receipt/Refund #</dt>
              <dd className="font-mono text-slate-900">{type === 'receipt' ? transaction.receiptNumber : transaction.refundNumber}</dd>
              <dt className="text-slate-500">Date</dt>
              <dd className="text-slate-900">{formatDateTime(type === 'receipt' ? transaction.paidAt : transaction.refundedAt)}</dd>
              <dt className="text-slate-500">Amount</dt>
              <dd className="font-semibold text-slate-900">{formatCurrency(Number(type === 'receipt' ? transaction.amount : -transaction.amount), currencySymbol)}</dd>
              <dt className="text-slate-500">Payment Method</dt>
              <dd className="text-slate-900">{transaction.paymentMethod?.name || 'N/A'}</dd>
              <dt className="text-slate-500">Reference No</dt>
              <dd className="text-slate-900 font-mono text-xs">{transaction.referenceNo || 'N/A'}</dd>
              <dt className="text-slate-500">Staff</dt>
              <dd className="text-slate-900">{transaction.receivedBy?.fullName || transaction.approvedBy?.fullName || 'Unknown'}</dd>
              <dt className="text-slate-500">Invoice #</dt>
              <dd className="text-slate-900 font-mono text-xs">{transaction.invoice?.invoiceNumber || 'N/A'}</dd>
              <dt className="text-slate-500">Invoice Type</dt>
              <dd className="text-slate-900">{transaction.invoice?.invoiceType || 'N/A'}</dd>
              <dt className="text-slate-500">Patient</dt>
              <dd className="text-slate-900">
                {transaction.invoice?.patient ? (
                  <>
                    {transaction.invoice.patient.patientCode} - {transaction.invoice.patient.firstName} {transaction.invoice.patient.lastName}
                  </>
                ) : 'N/A'}
              </dd>
              {type === 'refund' && transaction.reason && (
                <>
                  <dt className="text-slate-500">Reason</dt>
                  <dd className="text-slate-900 col-span-full">{transaction.reason}</dd>
                </>
              )}
              <dt className="text-slate-500">Invoice Items</dt>
              <dd className="col-span-full">
                <table className="w-full text-xs border border-slate-200 rounded">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-2 py-1 text-left">Description</th>
                      <th className="px-2 py-1 text-right">Qty</th>
                      <th className="px-2 py-1 text-right">Unit Price</th>
                      <th className="px-2 py-1 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transaction.invoice?.items?.map((item: any, idx: number) => (
                      <tr key={idx} className="border-t border-slate-100">
                        <td className="px-2 py-1">{item.description}</td>
                        <td className="px-2 py-1 text-right">{item.quantity}</td>
                        <td className="px-2 py-1 text-right">{formatCurrency(Number(item.unitPrice), currencySymbol)}</td>
                        <td className="px-2 py-1 text-right">{formatCurrency(Number(item.lineTotal), currencySymbol)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </dd>
            </dl>
          )}
        </div>
      </div>
    </div>
  );
}