import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth.jsx'
import { Alert, Badge, Button, Dialog, EmptyState, Field, LoadingState, Page, Table, useToast } from '../components.jsx'
import { IconFlask, IconPlus, IconSearch } from '../icons'
import { when } from '../format'

const FILTERS = [
  ['', 'All'],
  ['ordered', 'Ordered'],
  ['collected', 'Collected'],
  ['resulted', 'To verify'],
  ['verified', 'Verified'],
]

export function LabOrders() {
  const { can } = useAuth()
  const toast = useToast()
  const [status, setStatus] = useState('')
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [resulting, setResulting] = useState(null)
  const [creating, setCreating] = useState(false)
  const [tests, setTests] = useState([])
  const [categories, setCategories] = useState([])
  const [selectedCategory, setSelectedCategory] = useState('')
  const [patientSearch, setPatientSearch] = useState('')
  const [patients, setPatients] = useState([])
  const [selectedPatient, setSelectedPatient] = useState(null)
  const [selectedTest, setSelectedTest] = useState(null)
  const [visitId, setVisitId] = useState('')

  async function load() {
    setBusy(true)
    setError('')
    try {
      const data = await api(`/api/lab-orders${status ? `?status=${status}` : ''}`)
      setRows(data.orders)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function loadTests() {
    try {
      const catData = await api('/api/lab-categories')
      setCategories(catData.categories)
      const params = new URLSearchParams()
      if (selectedCategory) params.set('categoryId', selectedCategory)
      const testData = await api(`/api/lab-tests?${params.toString()}`)
      setTests(testData.tests)
    } catch (err) {
      console.error('Failed to load tests:', err)
    }
  }

  async function searchPatients() {
    if (!patientSearch.trim()) return
    try {
      const data = await api(`/api/patients?q=${encodeURIComponent(patientSearch.trim())}`)
      setPatients(data.items)
    } catch (err) {
      console.error('Failed to search patients:', err)
    }
  }

  async function createOrder() {
    if (!selectedPatient || !selectedTest) return
    setBusy(true)
    try {
      const body = {
        patientId: selectedPatient.id,
        testId: selectedTest,
        testName: selectedTest.name,
        visitId: visitId ? Number(visitId) : null,
      }
      await api('/api/lab-orders', { method: 'POST', body })
      toast.success('Lab order created.')
      setCreating(false)
      setSelectedPatient(null)
      setSelectedTest(null)
      setVisitId('')
      setPatientSearch('')
      setPatients([])
      load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function act(id, action) {
    try {
      await api(`/api/lab-orders/${id}`, { method: 'PATCH', body: { action } })
      toast.success('Lab order updated.')
      load()
    } catch (err) {
      toast.error(err.message)
    }
  }

  useEffect(() => { load() }, [status])
  useEffect(() => { loadTests() }, [selectedCategory])

  return (
    <Page title="Lab orders" intro="Work through samples, results, and verification.">
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="row">
          {FILTERS.map(([key, label]) => (
            <Button key={key || 'all'} size="sm" variant={status === key ? 'primary' : 'default'} onClick={() => setStatus(key)}>{label}</Button>
          ))}
          {can('lab.order') && <Button size="sm" onClick={() => { setCreating(true); loadTests(); }} icon={IconPlus} style={{ marginLeft: 'auto' }}>New Order</Button>}
          <Button size="sm" onClick={load} loading={busy} style={{ marginLeft: 8 }}>Refresh</Button>
        </div>
      </div>

      {creating && (
        <CreateOrderDialog
          onClose={() => { setCreating(false); setSelectedPatient(null); setSelectedTest(null); setVisitId(''); setPatientSearch(''); setPatients([]); }}
          onCreated={() => { setCreating(false); load(); }}
          categories={categories}
          selectedCategory={selectedCategory}
          setSelectedCategory={setSelectedCategory}
          tests={tests}
          selectedTest={selectedTest}
          setSelectedTest={setSelectedTest}
          patientSearch={patientSearch}
          setPatientSearch={setPatientSearch}
          patients={patients}
          selectedPatient={selectedPatient}
          setSelectedPatient={setSelectedPatient}
          visitId={visitId}
          setVisitId={setVisitId}
          busy={busy}
          error={error}
          setError={setError}
        />
      )}

      {error && !creating ? <Alert kind="error">{error}</Alert> : null}
      {busy && !creating ? <LoadingState /> : null}
      {!busy && !creating && rows.length === 0 && !error ? (
        <div className="card"><EmptyState icon={IconFlask} title="No lab orders" message="Nothing in this queue right now." /></div>
      ) : null}
      {!busy && !creating && rows.length > 0 ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Test</th><th>Patient</th><th>Doctor</th><th>Status</th><th>Ordered</th><th></th></tr></thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id}>
                  <td><b>{o.testName}</b>{o.resultText ? <div className="sub" style={{ whiteSpace: 'pre-wrap' }}>{o.resultText}</div> : null}</td>
                  <td>{o.patientName}<div className="sub">{o.registrationNumber}</div></td>
                  <td>{o.doctorName || '—'}</td>
                  <td><Badge status={o.status}>{o.status}</Badge></td>
                  <td>{when(o.createdAt)}</td>
                  <td className="num">
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      {can('lab.collect') && o.status === 'ordered' ? <Button size="sm" onClick={() => act(o.id, 'collect')}>Collect</Button> : null}
                      {can('lab.result') && o.status === 'collected' ? <Button size="sm" variant="primary" onClick={() => setResulting(o)}>Enter result</Button> : null}
                      {can('lab.verify') && o.status === 'resulted' ? <Button size="sm" variant="green" onClick={() => act(o.id, 'verify')}>Verify</Button> : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {resulting ? <ResultDialog order={resulting} onClose={() => setResulting(null)} onSaved={() => { setResulting(null); toast.success('Result saved.'); load() }} /> : null}
    </Page>
  )
}

function CreateOrderDialog({ onClose, onCreated, categories, selectedCategory, setSelectedCategory, tests, selectedTest, setSelectedTest, patientSearch, setPatientSearch, patients, selectedPatient, setSelectedPatient, visitId, setVisitId, busy, error, setError }) {
  const [visitList, setVisitList] = useState([])

  useEffect(() => {
    if (selectedPatient) {
      api(`/api/visits?patientId=${selectedPatient.id}`).then(setVisitList).catch(console.error)
    } else {
      setVisitList([])
    }
  }, [selectedPatient])

  return (
    <Dialog
      title="Create Lab Order"
      icon={IconFlask}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={createOrder} disabled={!selectedPatient || !selectedTest}>Create Order</Button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); createOrder() }}>
        {error ? <Alert kind="error">{error}</Alert> : null}

        <Field label="Category">
          <select value={selectedCategory} onChange={(e) => setSelectedCategory(e.target.value)}>
            <option value="">All Categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>

        <Field label="Patient" required>
          <div>
            <input
              value={patientSearch}
              onChange={(e) => { setPatientSearch(e.target.value); if (e.target.value.length >= 2) searchPatients() }}
              placeholder="Type to search by name, mobile, or patient ID"
              autoFocus
            />
            {patients.length > 0 && (
              <ul className="pick-list">
                {patients.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className={`btn ${selectedPatient?.id === p.id ? 'picked' : ''}`}
                      onClick={() => { setSelectedPatient(p); setPatientSearch(''); setPatients([]); }}
                    >
                      {p.fullName} · {p.registrationNumber} · {p.mobile}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {selectedPatient && (
              <div className="row" style={{ marginTop: 8, gap: 8 }}>
                <span className="pill pill-verified">{selectedPatient.fullName} · {selectedPatient.registrationNumber}</span>
                <Button type="button" size="sm" variant="default" onClick={() => { setSelectedPatient(null); setPatientSearch(''); }}>Change</Button>
              </div>
            )}
          </div>
        </Field>

        <Field label="Test" required>
          {selectedTest ? (
            <div className="row" style={{ gap: 8, alignItems: 'center' }}>
              <span className="pill pill-verified">{selectedTest.name}</span>
              <Button type="button" size="sm" variant="default" onClick={() => setSelectedTest(null)}>Change</Button>
            </div>
          ) : (
            <select value={selectedTest ? String(selectedTest.id) : ''} onChange={(e) => { const t = tests.find(x => String(x.id) === e.target.value); setSelectedTest(t || null); }}>
              <option value="">Select a test</option>
              {tests.map((t) => <option key={t.id} value={t.id}>{t.name} {t.short_name ? `(${t.short_name})` : ''}</option>)}
            </select>
          )}
        </Field>

        <Field label="Visit (optional)">
          <select value={visitId} onChange={(e) => setVisitId(e.target.value)}>
            <option value="">— No visit —</option>
            {visitList.map((v) => <option key={v.id} value={v.id}>{when(v.visitAt)} · Dr. {v.doctorName} · {v.departmentName}</option>)}
          </select>
          <span className="hint">Link this order to a specific visit for billing context.</span>
        </Field>
      </form>
    </Dialog>
  )
}

function ResultDialog({ order, onClose, onSaved }) {
  const [results, setResults] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (order.items) {
      const initial = {}
      order.items.forEach((item) => {
        initial[item.parameter_id] = { value: item.result_value || '', text: item.result_text || '' }
      })
      setResults(initial)
    }
  }, [order])

  function handleChange(paramId, field, value) {
    setResults((prev) => ({ ...prev, [paramId]: { ...prev[paramId], [field]: value } }))
  }

  async function submit(event) {
    event.preventDefault()
    const paramResults = Object.entries(results).map(([parameterId, r]) => ({
      parameterId: Number(parameterId),
      value: r.value,
      text: r.text,
    })).filter((r) => r.value || r.text)

    if (paramResults.length === 0) { setError('Enter at least one parameter result.'); return }

    setBusy(true)
    try {
      await api(`/api/lab-orders/${order.id}`, { method: 'PATCH', body: { action: 'result', results: paramResults } })
      onSaved()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const items = order.items || []

  return (
    <Dialog
      title={`Results · ${order.testName}`}
      icon={IconFlask}
      onClose={onClose}
      footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Save results</Button></>}
    >
      <form onSubmit={submit}>
        {error ? <Alert kind="error">{error}</Alert> : null}
        {items.length === 0 ? (
          <Field label="Result" required>
            <textarea value={results.text || ''} onChange={(e) => handleChange('text', 'text', e.target.value)} placeholder="Type the test result…" autoFocus />
          </Field>
        ) : (
          <div style={{ maxHeight: 400, overflow: 'auto' }}>
            {items.map((item) => (
              <div key={item.parameter_id} className="card" style={{ marginBottom: 12 }}>
                <div style={{ fontWeight: 600, marginBottom: 8 }}>{item.parameter_name} {item.unit ? <span className="sub"> ({item.unit})</span> : null}</div>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <Field label="Value" style={{ flex: 1, minWidth: 150 }}>
                    <input value={results[item.parameter_id]?.value || ''} onChange={(e) => handleChange(item.parameter_id, 'value', e.target.value)} />
                  </Field>
                  {item.reference_male || item.reference_female ? (
                    <Field label="Reference" style={{ flex: 1, minWidth: 150 }}>
                      <span className="muted">
                        {item.reference_male ? `M: ${item.reference_male}` : ''}
                        {item.reference_male && item.reference_female ? ' | ' : ''}
                        {item.reference_female ? `F: ${item.reference_female}` : ''}
                      </span>
                    </Field>
                  ) : null}
                </div>
                <Field label="Notes" style={{ marginTop: 8 }}>
                  <textarea value={results[item.parameter_id]?.text || ''} onChange={(e) => handleChange(item.parameter_id, 'text', e.target.value)} rows={2} placeholder="Additional notes…" />
                </Field>
              </div>
            ))}
          </div>
        )}
      </form>
    </Dialog>
  )
}