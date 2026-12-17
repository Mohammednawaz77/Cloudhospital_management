import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth.jsx'
import { Alert, Badge, Button, Dialog, EmptyState, Field, LoadingState, Page, Pager, useToast } from '../components.jsx'
import { IconReceipt } from '../icons'
import { money, paymentLabel, todayInput, when } from '../format'

const FILTERS = [['', 'All'], ['unpaid', 'Unpaid'], ['partial', 'Partial'], ['paid', 'Paid']]

export function Bills() {
  const { hospital } = useAuth()
  const toast = useToast()
  const currency = hospital.currencyLabel || ''
  const [status, setStatus] = useState('')
  const [items, setItems] = useState([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [paying, setPaying] = useState(null)

  async function load(nextPage = 1) {
    setBusy(true)
    setError('')
    try {
      const data = await api(`/api/bills?status=${status}&page=${nextPage}`)
      setItems(data.items)
      setHasMore(data.hasMore)
      setPage(nextPage)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => { load(1) /* eslint-disable-next-line */ }, [status])

  return (
    <Page title="Bills" intro="Consultation bills are created at reception. Record payments here when needed.">
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="row">
          {FILTERS.map(([key, label]) => <Button key={key || 'all'} size="sm" variant={status === key ? 'primary' : 'default'} onClick={() => setStatus(key)}>{label}</Button>)}
          <Button size="sm" onClick={() => load(page)} loading={busy} style={{ marginLeft: 'auto' }}>Refresh</Button>
        </div>
      </div>
      {error ? <Alert kind="error">{error}</Alert> : null}
      {busy ? <LoadingState /> : null}
      {!busy && items.length === 0 && !error ? <div className="card"><EmptyState icon={IconReceipt} title="No bills" message="Nothing in this view." /></div> : null}
      {!busy && items.length > 0 ? (
        <>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Patient</th><th>Description</th><th className="num">Amount</th><th className="num">Paid</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {items.map((b) => (
                  <tr key={b.id}>
                    <td><b>{b.patientName}</b><div className="sub">{b.registrationNumber}</div></td>
                    <td>{b.description}</td>
                    <td className="num">{money(b.amountCents, currency)}</td>
                    <td className="num">{money(b.paidCents, currency)}</td>
                    <td><Badge status={b.status}>{paymentLabel(b.status)}</Badge></td>
                    <td className="num">{b.status !== 'paid' ? <Button size="sm" variant="green" onClick={() => setPaying(b)}>Payment</Button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} hasMore={hasMore} onPage={load} />
        </>
      ) : null}

      {paying ? <PaymentDialog bill={paying} currency={currency} onClose={() => setPaying(null)} onSaved={() => { setPaying(null); toast.success('Payment recorded.'); load(page) }} /> : null}
    </Page>
  )
}

function PaymentDialog({ bill, currency, onClose, onSaved }) {
  const due = bill.amountCents - bill.paidCents
  const [amount, setAmount] = useState((due / 100).toFixed(2))
  const [method, setMethod] = useState('Cash')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit() {
    setError('')
    if (!Number(amount) || Number(amount) <= 0) { setError('Enter a payment amount greater than zero.'); return }
    setBusy(true)
    try {
      await api(`/api/bills/${bill.id}/payments`, { method: 'POST', body: { amount, method } })
      onSaved()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <Dialog title="Record payment" icon={IconReceipt} onClose={onClose} footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="green" loading={busy} onClick={submit}>Record</Button></>}>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <p className="muted" style={{ margin: 0 }}>{bill.patientName} · due {money(due, currency)}</p>
      <div className="form-row">
        <Field label="Amount" required><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Method"><select value={method} onChange={(e) => setMethod(e.target.value)}><option>Cash</option><option>Card</option><option>Other</option></select></Field>
      </div>
    </Dialog>
  )
}

export function PaymentReport() {
  const { hospital } = useAuth()
  const currency = hospital.currencyLabel || ''
  const [from, setFrom] = useState(todayInput())
  const [to, setTo] = useState(todayInput())
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)

  async function run(event) {
    event.preventDefault()
    setError('')
    if (!from || !to) { setError('Choose a start date and an end date.'); return }
    setBusy(true)
    try {
      const data = await api(`/api/billing/report?from=${from}&to=${to}`)
      setRows(data.payments)
      setLoaded(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const total = rows.reduce((sum, r) => sum + r.amountCents, 0)

  return (
    <Page title="Payment report" intro="List payments between two dates.">
      <form className="card" onSubmit={run} style={{ marginBottom: 18 }}>
        <div className="inline-form">
          <Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Button type="submit" variant="primary" loading={busy}>Run report</Button>
        </div>
        {error ? <Alert kind="error">{error}</Alert> : null}
      </form>

      {loaded && rows.length === 0 && !error ? <div className="card"><EmptyState icon={IconReceipt} title="No payments" message="No payments were recorded in this period." /></div> : null}

      {rows.length > 0 ? (
        <>
          <div className="table-wrap">
            <table>
              <thead><tr><th>When</th><th>Patient</th><th>Description</th><th>Method</th><th className="num">Amount</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td>{when(r.paidAt)}</td>
                    <td><b>{r.patientName}</b><div className="sub">{r.registrationNumber}</div></td>
                    <td>{r.description}</td>
                    <td>{r.method}</td>
                    <td className="num">{money(r.amountCents, currency)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td colSpan={4} style={{ fontWeight: 700, textAlign: 'right' }}>Total</td><td className="num" style={{ fontWeight: 700 }}>{money(total, currency)}</td></tr>
              </tfoot>
            </table>
          </div>
        </>
      ) : null}
    </Page>
  )
}