import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth.jsx'
import { Alert, Badge, Button, Dialog, EmptyState, Field, LoadingState, Page, Table, useToast } from '../components.jsx'
import { IconFlask, IconPlus, IconPrint, IconSearch, IconReceipt, IconChevronLeft } from '../icons'
import { when, money, paymentLabel } from '../format'
import { useParams } from 'react-router-dom'

const STATUS_FILTERS = [
  ['', 'All'],
  ['unpaid', 'Unpaid'],
  ['partial', 'Partial'],
  ['paid', 'Paid'],
]

export function LabBilling() {
  const { can } = useAuth()
  const toast = useToast()
  const [status, setStatus] = useState('')
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [printing, setPrinting] = useState(null)

  async function load() {
    setBusy(true)
    setError('')
    try {
      const data = await api(`/api/lab-bills?status=${status}&page=${page}&size=20`)
      setRows(data.items)
      setHasMore(data.hasMore)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => { load() }, [status, page])

  function handlePrint(bill) {
    setPrinting(bill.id)
    const printWindow = window.open(`/lab/bills/${bill.id}/print`, '_blank')
    if (printWindow) {
      printWindow.onload = () => setPrinting(null)
    } else {
      setPrinting(null)
      toast.error('Please allow popups for this site to print.')
    }
  }

  return (
    <Page title="Lab Billing" intro="View and print lab bill receipts.">
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {STATUS_FILTERS.map(([key, label]) => (
            <Button key={key || 'all'} size="sm" variant={status === key ? 'primary' : 'default'} onClick={() => { setStatus(key); setPage(1); }}>
              {label}
            </Button>
          ))}
          <Button size="sm" onClick={load} loading={busy} style={{ marginLeft: 'auto' }}>Refresh</Button>
        </div>
      </div>

      {error ? <Alert kind="error">{error}</Alert> : null}
      {busy ? <LoadingState /> : null}
      {!busy && rows.length === 0 && !error ? (
        <div className="card"><EmptyState icon={IconFlask} title="No lab bills" message="No bills match the current filter." /></div>
      ) : null}
      {!busy && rows.length > 0 ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Bill ID</th>
                <th>Patient</th>
                <th>Doctor</th>
                <th>Total</th>
                <th>Paid</th>
                <th>Status</th>
                <th>Date</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id}>
                  <td><b>#{b.id}</b></td>
                  <td>{b.patientName}<div className="sub">{b.registrationNumber}</div></td>
                  <td>{b.doctorName || '—'}</td>
                  <td className="num">{money(b.totalCents)}</td>
                  <td className="num">{money(b.paidCents)}</td>
                  <td><Badge status={b.status}>{b.status}</Badge></td>
                  <td>{when(b.createdAt)}</td>
                  <td className="num">
                    <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                      {can('lab.billing') && <Button size="sm" icon={IconPrint} onClick={() => handlePrint(b)} disabled={printing === b.id}>Print</Button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {!busy && hasMore && (
        <div className="pager">
          <Button size="sm" icon={IconChevronLeft} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="muted">Page {page}</span>
          <Button size="sm" disabled={!hasMore} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
    </Page>
  )
}

export function LabBillPrint() {
  const [bill, setBill] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const { id } = useParams()

  useEffect(() => {
    let active = true
    setLoading(true)
    api(`/api/lab-bills/${id}`)
      .then((res) => { if (active) setBill(res.bill) })
      .catch((err) => { if (active) setError(err.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [id])

  if (loading) return <div className="print-page"><LoadingState label="Preparing the receipt…" /></div>
  if (error) return <div className="print-page"><div style={{ width: 'min(200mm,100%)', margin: '0 auto' }}><Alert kind="error">{error}</Alert></div></div>
  if (!bill) return null

  const currency = bill.currency_label || ''
  const payments = bill.payments || []
  const items = bill.items || []

  useEffect(() => { window.print() }, [])

  return (
    <div className="print-page">
      <div className="print-toolbar no-print">
        <button className="btn btn-sm" onClick={() => window.history.back()}>Back</button>
        <span className="pt-title">Lab Bill Receipt · #{bill.id}</span>
        <Button variant="green" icon={IconPrint} onClick={() => window.print()}>Print</Button>
      </div>

      <div className="sheet">
        <div className="sheet-head">
          <h1>{bill.hospital_name || 'Hospital'}</h1>
          {bill.hospital_address ? <p className="sh-sub">{bill.hospital_address}</p> : null}
          {bill.hospital_phone || bill.hospital_email ? (
            <p className="sh-contact">
              {[bill.hospital_phone ? `Tel: ${bill.hospital_phone}` : '', bill.hospital_email || ''].filter(Boolean).join('   ·   ')}
            </p>
          ) : null}
          <hr style={{ borderColor: '#ccc', margin: '12px 0' }} />
          <p style={{ textAlign: 'center', fontWeight: 700, fontSize: '1.2rem', margin: '8px 0' }}>LAB BILL RECEIPT</p>
        </div>

        <div className="sheet-meta">
          <div><strong>Bill #:</strong><span className="val">{bill.id}</span></div>
          <div><strong>Date:</strong><span className="val">{when(bill.created_at)}</span></div>
          <div><strong>Patient:</strong><span className="val">{bill.patient_name}</span></div>
          <div><strong>Patient ID:</strong><span className="val">{bill.registration_number}</span></div>
          <div><strong>Age/Sex:</strong><span className="val">{bill.age_years ? `${bill.age_years} yrs` : '—'} / {bill.gender}</span></div>
          <div><strong>Doctor:</strong><span className="val">{bill.doctor_name || 'Self / Walk-in'}</span></div>
          <div><strong>Status:</strong><span className="val">{paymentLabel(bill.status)}</span></div>
        </div>

        <div className="rx">
          <h2>ITEMS</h2>
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}>
            <thead>
              <tr style={{ borderBottom: '2px solid #333' }}>
                <th style={{ textAlign: 'left', padding: '6px 8px' }}>Test</th>
                <th style={{ textAlign: 'right', padding: '6px 8px' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} style={{ borderBottom: '1px solid #ddd' }}>
                  <td style={{ padding: '6px 8px' }}>{item.test_name}</td>
                  <td style={{ padding: '6px 8px', textAlign: 'right' }}>{money(item.price_cents, currency)}</td>
                </tr>
              ))}
              <tr style={{ borderBottom: '2px solid #333', fontWeight: 700 }}>
                <td style={{ padding: '8px' }}>Total</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>{money(bill.total_cents, currency)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {payments.length > 0 && (
          <div className="rx" style={{ marginTop: 16 }}>
            <h2>PAYMENTS RECEIVED</h2>
            <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}>
              <thead>
                <tr style={{ borderBottom: '2px solid #333' }}>
                  <th style={{ textAlign: 'left', padding: '6px 8px' }}>Date</th>
                  <th style={{ textAlign: 'left', padding: '6px 8px' }}>Method</th>
                  <th style={{ textAlign: 'right', padding: '6px 8px' }}>Amount</th>
                  <th style={{ textAlign: 'left', padding: '6px 8px' }}>Note</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} style={{ borderBottom: '1px solid #ddd' }}>
                    <td style={{ padding: '6px 8px' }}>{when(p.paid_at)}</td>
                    <td style={{ padding: '6px 8px' }}>{p.method}</td>
                    <td style={{ padding: '6px 8px', textAlign: 'right' }}>{money(p.amount_cents, currency)}</td>
                    <td style={{ padding: '6px 8px' }}>{p.note || '—'}</td>
                  </tr>
                ))}
                <tr style={{ borderBottom: '2px solid #333', fontWeight: 700 }}>
                  <td style={{ padding: '8px' }} colSpan={2}>Total Paid</td>
                  <td style={{ padding: '8px', textAlign: 'right' }}>{money(bill.paid_cents, currency)}</td>
                  <td style={{ padding: '8px' }}></td>
                </tr>
                {bill.paid_cents < bill.total_cents && (
                  <tr style={{ fontWeight: 700, color: '#b42318' }}>
                    <td style={{ padding: '8px' }} colSpan={2}>Balance Due</td>
                    <td style={{ padding: '8px', textAlign: 'right' }}>{money(bill.total_cents - bill.paid_cents, currency)}</td>
                    <td style={{ padding: '8px' }}></td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="sheet-foot">
          <div>Generated on: {new Date().toLocaleString()}</div>
          <div className="sig"><div className="line">Authorized Signature</div></div>
        </div>
      </div>
    </div>
  )
}