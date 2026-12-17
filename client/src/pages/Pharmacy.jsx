import { useEffect, useState } from 'react'
import { api } from '../api'
import { Alert, Badge, Button, EmptyState, Field, LoadingState, Page, useToast } from '../components.jsx'
import { IconPill, IconSearch } from '../icons'
import { money, paymentLabel, when } from '../format'

export function Dispense() {
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [visits, setVisits] = useState([])
  const [selected, setSelected] = useState(null)
  const [medicines, setMedicines] = useState([])
  const [dispenses, setDispenses] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { api('/api/medicines').then((d) => setMedicines(d.medicines)).catch(() => {}) }, [])

  async function search(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const data = await api(`/api/pharmacy/visits?q=${encodeURIComponent(query.trim())}`)
      setVisits(data.visits)
      if (!data.visits.length) setError('No matching visits.')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function choose(visit) {
    setSelected(visit)
    setDispenses([])
    try {
      const data = await api(`/api/dispenses?patientId=${visit.patientId}`)
      setDispenses(data.dispenses)
    } catch { /* ignore */ }
  }

  async function reloadDispenses() {
    if (!selected) return
    const data = await api(`/api/dispenses?patientId=${selected.patientId}`)
    setDispenses(data.dispenses)
  }

  return (
    <Page title="Dispense medicine" intro="Find the visit, then record the medicines handed to the patient.">
      <div className="card" style={{ marginBottom: 18 }}>
        <form className="inline-form" onSubmit={search}>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Patient name, mobile, or patient ID" aria-label="Search visits" autoFocus />
          <Button type="submit" variant="primary" loading={busy} icon={IconSearch}>Find visit</Button>
        </form>
        {error ? <Alert kind="error">{error}</Alert> : null}
        {!busy && visits.length > 0 && !selected ? (
          <ul className="pick-list">
            {visits.map((v) => (
              <li key={v.id}>
                <button type="button" className="btn" onClick={() => choose(v)}>
                  {v.patientName} · {v.registrationNumber} · {when(v.visitAt)} · {v.doctorName}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {selected ? (
        <div className="two-col">
          <div className="card">
            <div className="row between" style={{ marginBottom: 14 }}>
              <div>
                <b>{selected.patientName}</b>
                <div className="muted" style={{ fontSize: '0.85rem' }}>{selected.registrationNumber} · {selected.doctorName}</div>
              </div>
              <Button size="sm" variant="ghost" onClick={() => { setSelected(null); setDispenses([]) }}>Change</Button>
            </div>
            <DispenseForm visit={selected} medicines={medicines} onDone={async () => { toast.success('Medicine dispensed.'); await reloadDispenses() }} />
          </div>

          <div className="card">
            <div className="section-title">Dispensed for this patient</div>
            {dispenses.length === 0 ? (
              <EmptyState icon={IconPill} title="Nothing dispensed" message="No medicines recorded for this patient yet." />
            ) : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Medicine</th><th>Qty</th><th>When</th></tr></thead>
                  <tbody>
                    {dispenses.map((d) => (
                      <tr key={d.id}>
                        <td><b>{d.medicineName}</b>{d.strength ? <span className="sub"> {d.strength}</span> : null}{d.note ? <div className="sub">{d.note}</div> : null}</td>
                        <td>{d.quantity} {d.unit}</td>
                        <td>{when(d.dispensedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </Page>
  )
}

function DispenseForm({ visit, medicines, onDone }) {
  const [medicineId, setMedicineId] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  async function submit(event) {
    event.preventDefault()
    setError('')
    if (!medicineId) { setError('Choose a medicine.'); return }
    if (!Number(quantity) || Number(quantity) <= 0) { setError('Enter a valid quantity.'); return }
    setBusy(true)
    try {
      await api('/api/dispenses', { method: 'POST', body: { visitId: visit.id, medicineId: Number(medicineId), quantity: Number(quantity), note } })
      setMedicineId(''); setQuantity('1'); setNote('')
      await onDone()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const selectedMed = medicines.find((m) => String(m.id) === String(medicineId))

  return (
    <form className="form" onSubmit={submit}>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <Field label="Medicine" required>
        <select value={medicineId} onChange={(e) => setMedicineId(e.target.value)}>
          <option value="">Select a medicine</option>
          {medicines.map((m) => <option key={m.id} value={m.id} disabled={m.quantity <= 0}>{m.name}{m.strength ? ` ${m.strength}` : ''} — stock {m.quantity}</option>)}
        </select>
      </Field>
      {selectedMed ? <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>Available: {selectedMed.quantity} {selectedMed.unit}{selectedMed.lowStock ? ' · low stock' : ''}</p> : null}
      <div className="form-row">
        <Field label="Quantity" required>
          <input type="number" min="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </Field>
        <Field label="Note" hint="Optional.">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Morning dose" />
        </Field>
      </div>
      <Button type="submit" variant="primary" loading={busy} icon={IconPill}>Dispense</Button>
    </form>
  )
}