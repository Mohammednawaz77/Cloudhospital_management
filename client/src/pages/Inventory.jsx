import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth.jsx'
import { Alert, Badge, Button, Dialog, EmptyState, Field, LoadingState, Page, useToast } from '../components.jsx'
import { IconBox } from '../icons'

export function Medicines() {
  const { can } = useAuth()
  const toast = useToast()
  const [rows, setRows] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [receiving, setReceiving] = useState(null)

  async function load() {
    setBusy(true)
    setError('')
    try {
      const [med, sup] = await Promise.all([api('/api/medicines'), api('/api/suppliers')])
      setRows(med.medicines)
      setSuppliers(sup.suppliers)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => { load() }, [])

  return (
    <Page
      title="Medicines"
      intro="Keep the medicine list and stock counts up to date."
      actions={can('inventory.write') ? <Button variant="primary" icon={IconBox} onClick={() => setAdding(true)}>Add medicine</Button> : null}
    >
      {error ? <Alert kind="error">{error}</Alert> : null}
      {busy ? <LoadingState /> : null}
      {!busy && rows.length === 0 && !error ? (
        <div className="card"><EmptyState icon={IconBox} title="No medicines" message="Add a medicine to start tracking stock." /></div>
      ) : null}
      {!busy && rows.length > 0 ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Medicine</th><th>Strength</th><th>Supplier</th><th className="num">Stock</th><th className="num">Reorder</th><th></th></tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <td><b>{m.name}</b></td>
                  <td>{m.strength || '—'}</td>
                  <td>{m.supplierName || '—'}</td>
                  <td className="num">{m.quantity} {m.unit}{m.lowStock ? <div><Badge status="low">Low</Badge></div> : null}</td>
                  <td className="num">{m.reorderLevel}</td>
                  <td className="num">{can('inventory.write') ? <Button size="sm" onClick={() => setReceiving(m)}>Receive</Button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {adding ? <AddMedicineDialog suppliers={suppliers} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); toast.success('Medicine added.'); load() }} /> : null}
      {receiving ? <ReceiveDialog medicine={receiving} onClose={() => setReceiving(null)} onSaved={() => { setReceiving(null); toast.success('Stock updated.'); load() }} /> : null}
    </Page>
  )
}

function AddMedicineDialog({ suppliers, onClose, onSaved }) {
  const [form, setForm] = useState({ name: '', strength: '', unit: 'unit', quantity: '0', reorderLevel: '0', supplierId: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  async function submit() {
    setError('')
    if (!form.name.trim()) { setError('Enter the medicine name.'); return }
    setBusy(true)
    try {
      await api('/api/medicines', { method: 'POST', body: { ...form, quantity: Number(form.quantity), reorderLevel: Number(form.reorderLevel), supplierId: form.supplierId ? Number(form.supplierId) : null } })
      onSaved()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title="Add medicine" icon={IconBox} onClose={onClose} footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Save</Button></>}>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <Field label="Name" required><input value={form.name} onChange={(e) => set('name', e.target.value)} autoFocus /></Field>
      <div className="form-row">
        <Field label="Strength"><input value={form.strength} onChange={(e) => set('strength', e.target.value)} placeholder="e.g. 500mg" /></Field>
        <Field label="Unit"><input value={form.unit} onChange={(e) => set('unit', e.target.value)} placeholder="tablet" /></Field>
      </div>
      <div className="form-row">
        <Field label="Starting quantity"><input type="number" min="0" value={form.quantity} onChange={(e) => set('quantity', e.target.value)} /></Field>
        <Field label="Reorder level"><input type="number" min="0" value={form.reorderLevel} onChange={(e) => set('reorderLevel', e.target.value)} /></Field>
      </div>
      <Field label="Supplier" hint="Optional."><select value={form.supplierId} onChange={(e) => set('supplierId', e.target.value)}><option value="">None</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
    </Dialog>
  )
}

function ReceiveDialog({ medicine, onClose, onSaved }) {
  const [quantity, setQuantity] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit() {
    setError('')
    if (!Number(quantity) || Number(quantity) <= 0) { setError('Enter the quantity received.'); return }
    setBusy(true)
    try {
      await api(`/api/medicines/${medicine.id}/receive`, { method: 'POST', body: { quantity: Number(quantity) } })
      onSaved()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title={`Receive · ${medicine.name}`} onClose={onClose} footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Add stock</Button></>}>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <p className="muted" style={{ margin: 0 }}>Current stock: {medicine.quantity} {medicine.unit}</p>
      <Field label="Quantity received" required><input type="number" min="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} autoFocus /></Field>
    </Dialog>
  )
}

export function Suppliers() {
  const { can } = useAuth()
  const toast = useToast()
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)

  async function load() {
    setBusy(true)
    setError('')
    try {
      const data = await api('/api/suppliers')
      setRows(data.suppliers)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => { load() }, [])

  return (
    <Page title="Suppliers" intro="Save supplier names and phone numbers." actions={can('inventory.write') ? <Button variant="primary" onClick={() => setAdding(true)}>Add supplier</Button> : null}>
      {error ? <Alert kind="error">{error}</Alert> : null}
      {busy ? <LoadingState /> : null}
      {!busy && rows.length === 0 && !error ? <div className="card"><EmptyState icon={IconBox} title="No suppliers" message="Add a supplier to link medicines to them." /></div> : null}
      {!busy && rows.length > 0 ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Phone</th><th>Notes</th></tr></thead>
            <tbody>{rows.map((s) => <tr key={s.id}><td><b>{s.name}</b></td><td>{s.phone || '—'}</td><td>{s.notes || '—'}</td></tr>)}</tbody>
          </table>
        </div>
      ) : null}
      {adding ? <AddSupplierDialog onClose={() => setAdding(false)} onSaved={() => { setAdding(false); toast.success('Supplier added.'); load() }} /> : null}
    </Page>
  )
}

function AddSupplierDialog({ onClose, onSaved }) {
  const [form, setForm] = useState({ name: '', phone: '', notes: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  async function submit() {
    setError('')
    if (!form.name.trim()) { setError('Enter the supplier name.'); return }
    setBusy(true)
    try {
      await api('/api/suppliers', { method: 'POST', body: form })
      onSaved()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return (
    <Dialog title="Add supplier" onClose={onClose} footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Save</Button></>}>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <Field label="Name" required><input value={form.name} onChange={(e) => set('name', e.target.value)} autoFocus /></Field>
      <Field label="Phone"><input value={form.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
      <Field label="Notes"><textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
    </Dialog>
  )
}