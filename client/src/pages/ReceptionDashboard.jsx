import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth.jsx'
import { Alert, Button, LoadingState, Page, Table, useToast } from '../components.jsx'
import { IconPrint, IconDownload, IconCalendar, IconReceipt } from '../icons'
import { when, money } from '../format'

export function ReceptionDashboard() {
  const { can } = useAuth()
  const toast = useToast()
  const [from, setFrom] = useState(() => new Date().toISOString().split('T')[0])
  const [to, setTo] = useState(() => new Date().toISOString().split('T')[0])
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    if (!from || !to) return
    setBusy(true)
    setError('')
    try {
      const res = await api(`/api/reception/collections?from=${from}&to=${to}`)
      setData(res)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => { load() }, [from, to])

  function handlePrint() {
    window.print()
  }

  function handleExport() {
    if (!data) return
    const rows = [
      ['Date', 'Total', 'Count', 'Cash', 'Card', 'UPI', 'Other', 'Consultation', 'Lab', 'Departments'],
      ...data.daily.map((d) => [
        d.date,
        d.total / 100,
        d.count,
        (d.byMethod?.Cash || 0) / 100,
        (d.byMethod?.Card || 0) / 100,
        (d.byMethod?.UPI || 0) / 100,
        (d.byMethod?.Other || 0) / 100,
        (d.bySource?.Consultation || 0) / 100,
        (d.bySource?.Lab || 0) / 100,
        Object.entries(d.byDepartment || {}).map(([k, v]) => `${k}: ${(v/100).toFixed(2)}`).join('; '),
      ]),
      ['GRAND TOTAL', data.grandTotal.total / 100, data.grandTotal.count,
        (data.grandTotal.byMethod?.Cash || 0) / 100,
        (data.grandTotal.byMethod?.Card || 0) / 100,
        (data.grandTotal.byMethod?.UPI || 0) / 100,
        (data.grandTotal.byMethod?.Other || 0) / 100,
        (data.grandTotal.bySource?.Consultation || 0) / 100,
        (data.grandTotal.bySource?.Lab || 0) / 100,
        Object.entries(data.grandTotal.byDepartment || {}).map(([k, v]) => `${k}: ${(v/100).toFixed(2)}`).join('; '),
      ],
    ]
    const csv = rows.map((r) => r.map((c) => `"${c}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `reception-collections-${from}-to-${to}.csv`
    a.click()
    URL.revokeObjectURL(url)
    toast.success('Report exported.')
  }

  return (
    <Page title="Reception Collections" intro="Day-by-day collections by payment mode and department.">
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <Field label="From">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To">
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Button onClick={load} loading={busy} icon={IconCalendar}>Load Report</Button>
          <Button onClick={handleExport} disabled={!data || busy} icon={IconDownload}>Export CSV</Button>
          <Button onClick={handlePrint} disabled={!data || busy} icon={IconPrint}>Print</Button>
        </div>
      </div>

      {error ? <Alert kind="error">{error}</Alert> : null}
      {busy ? <LoadingState /> : null}

      {data && data.daily.length === 0 && !busy && !error ? (
        <div className="card" style={{ textAlign: 'center', padding: 40 }}>
          <IconReceipt width={48} height={48} style={{ color: 'var(--muted)', marginBottom: 12 }} />
          <h3 style={{ margin: '0 0 8px' }}>No collections found</h3>
          <p className="muted">No payments recorded for the selected date range.</p>
        </div>
      ) : null}

      {data && data.daily.length > 0 ? (
        <>
          <div className="card" style={{ marginBottom: 18 }}>
            <h3 style={{ margin: '0 0 12px' }}>Grand Total</h3>
            <div className="row" style={{ gap: 24, flexWrap: 'wrap' }}>
              <div><strong>Total Collected:</strong> <span style={{ fontSize: '1.5rem', color: 'var(--green)' }}>{money(data.grandTotal.total)}</span></div>
              <div><strong>Transaction Count:</strong> <span style={{ fontSize: '1.5rem' }}>{data.grandTotal.count}</span></div>
              <div><strong>By Payment Mode:</strong>
                <ul style={{ margin: '8px 0 0', paddingLeft: 20 }}>
                  {Object.entries(data.grandTotal.byMethod || {}).map(([method, amt]) => (
                    <li key={method}>{method}: {money(amt)}</li>
                  ))}
                </ul>
              </div>
              <div><strong>By Source:</strong>
                <ul style={{ margin: '8px 0 0', paddingLeft: 20 }}>
                  {Object.entries(data.grandTotal.bySource || {}).map(([source, amt]) => (
                    <li key={source}>{source}: {money(amt)}</li>
                  ))}
                </ul>
              </div>
              <div><strong>By Department:</strong>
                <ul style={{ margin: '8px 0 0', paddingLeft: 20 }}>
                  {Object.entries(data.grandTotal.byDepartment || {}).map(([dept, amt]) => (
                    <li key={dept}>{dept}: {money(amt)}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          <div className="card">
            <h3 style={{ margin: '0 0 12px' }}>Daily Breakdown</h3>
            <Table head={[
              { label: 'Date' },
              { label: 'Total', num: true },
              { label: 'Count', num: true },
              { label: 'Cash', num: true },
              { label: 'Card', num: true },
              { label: 'UPI', num: true },
              { label: 'Other', num: true },
              { label: 'Consultation', num: true },
              { label: 'Lab', num: true },
              { label: 'Departments' },
            ]}>
              {data.daily.map((d) => (
                <tr key={d.date}>
                  <td><strong>{d.date}</strong></td>
                  <td className="num"><strong>{money(d.total)}</strong></td>
                  <td className="num">{d.count}</td>
                  <td className="num">{money(d.byMethod?.Cash || 0)}</td>
                  <td className="num">{money(d.byMethod?.Card || 0)}</td>
                  <td className="num">{money(d.byMethod?.UPI || 0)}</td>
                  <td className="num">{money(d.byMethod?.Other || 0)}</td>
                  <td className="num">{money(d.bySource?.Consultation || 0)}</td>
                  <td className="num">{money(d.bySource?.Lab || 0)}</td>
                  <td>
                    {Object.entries(d.byDepartment || {}).map(([dept, amt]) => (
                      <div key={dept} className="sub">{dept}: {money(amt)}</div>
                    ))}
                  </td>
                </tr>
              ))}
              <tr style={{ fontWeight: 700, background: 'var(--muted)', borderTop: '2px solid var(--border)' }}>
                <td>GRAND TOTAL</td>
                <td className="num">{money(data.grandTotal.total)}</td>
                <td className="num">{data.grandTotal.count}</td>
                <td className="num">{money(data.grandTotal.byMethod?.Cash || 0)}</td>
                <td className="num">{money(data.grandTotal.byMethod?.Card || 0)}</td>
                <td className="num">{money(data.grandTotal.byMethod?.UPI || 0)}</td>
                <td className="num">{money(data.grandTotal.byMethod?.Other || 0)}</td>
                <td className="num">{money(data.grandTotal.bySource?.Consultation || 0)}</td>
                <td className="num">{money(data.grandTotal.bySource?.Lab || 0)}</td>
                <td>
                  {Object.entries(data.grandTotal.byDepartment || {}).map(([dept, amt]) => (
                    <div key={dept} className="sub">{dept}: {money(amt)}</div>
                  ))}
                </td>
              </tr>
            </Table>
          </div>
        </>
      ) : null}
    </Page>
  )
}