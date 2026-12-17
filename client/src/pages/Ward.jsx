import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth.jsx'
import { Alert, Badge, Button, Dialog, EmptyState, Field, LoadingState, Page, PatientPicker, useToast } from '../components.jsx'
import { IconBed, IconPlus } from '../icons'
import { when } from '../format'

export function WardBoard() {
  const { can } = useAuth()
  const toast = useToast()
  const [data, setData] = useState({ wards: [], beds: [], notes: [] })
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [assignBed, setAssignBed] = useState(null)
  const [noteFor, setNoteFor] = useState(null)
  const [addingWard, setAddingWard] = useState(false)

  async function load() {
    setBusy(true)
    setError('')
    try {
      const res = await api('/api/ward-board')
      setData(res)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => { load() }, [])

  const bedsByWard = useMemo(() => {
    const map = {}
    for (const bed of data.beds) {
      if (!map[bed.wardId]) map[bed.wardId] = []
      map[bed.wardId].push(bed)
    }
    return map
  }, [data.beds])

  async function release(assignmentId) {
    try {
      await api(`/api/bed-assignments/${assignmentId}/release`, { method: 'POST' })
      toast.success('Bed is now free.')
      load()
    } catch (err) {
      toast.error(err.message)
    }
  }

  return (
    <Page
      title="Wards and beds"
      intro="Occupancy, assignments, and nursing notes."
      actions={can('hospital.write') ? <Button variant="primary" icon={IconPlus} onClick={() => setAddingWard(true)}>Add ward</Button> : null}
    >
      {error ? <Alert kind="error">{error}</Alert> : null}
      {busy ? <LoadingState /> : null}

      {!busy && data.wards.length === 0 && !error ? (
        <div className="card"><EmptyState icon={IconBed} title="No wards yet" message="Add a ward, then add beds to it." /></div>
      ) : null}

      {!busy && data.wards.map((ward) => (
        <div className="card" key={ward.id} style={{ marginBottom: 16 }}>
          <div className="row between" style={{ marginBottom: 12 }}>
            <h3 style={{ fontSize: '1.05rem' }}>{ward.name}</h3>
            {can('hospital.write') ? <AddBedButton wardId={ward.id} onSaved={() => { toast.success('Bed added.'); load() }} /> : null}
          </div>
          {(bedsByWard[ward.id] || []).length === 0 ? (
            <p className="empty">No beds in this ward.</p>
          ) : (
            <div className="grid">
              {(bedsByWard[ward.id] || []).map((bed) => (
                <div key={bed.id} className="card" style={{ boxShadow: 'none', background: bed.patientId ? 'var(--blue-soft)' : 'var(--surface)' }}>
                  <div className="row between">
                    <b>Bed {bed.label}</b>
                    <Badge status={bed.patientId ? 'active' : 'inactive'}>{bed.patientId ? 'Occupied' : 'Free'}</Badge>
                  </div>
                  {bed.patientId ? (
                    <>
                      <div style={{ marginTop: 8, fontWeight: 600 }}>{bed.patientName}</div>
                      <div className="muted" style={{ fontSize: '0.82rem' }}>{bed.registrationNumber} · since {when(bed.startedAt)}</div>
                      {can('ward.write') ? <div className="row" style={{ marginTop: 10 }}><Button size="sm" onClick={() => setNoteFor(bed)}>Note</Button><Button size="sm" variant="danger" onClick={() => release(bed.assignmentId)}>Free bed</Button></div> : null}
                    </>
                  ) : (
                    can('ward.write') ? <Button size="sm" variant="primary" style={{ marginTop: 10 }} onClick={() => setAssignBed(bed)}>Assign patient</Button> : <p className="empty" style={{ marginTop: 8 }}>Free</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}

      {!busy && data.notes.length > 0 ? (
        <div className="card">
          <div className="section-title">Recent nursing notes</div>
          <div className="stack">
            {data.notes.map((n) => (
              <div key={n.id} className="card" style={{ boxShadow: 'none' }}>
                <div className="row between"><b>{n.patientName}</b><span className="muted" style={{ fontSize: '0.82rem' }}>{when(n.recordedAt)}{n.recordedBy ? ` · ${n.recordedBy}` : ''}</span></div>
                <p style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>{n.note}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {assignBed ? <AssignDialog bed={assignBed} onClose={() => setAssignBed(null)} onSaved={() => { setAssignBed(null); toast.success('Patient assigned.'); load() }} /> : null}
      {noteFor ? <NoteDialog bed={noteFor} onClose={() => setNoteFor(null)} onSaved={() => { setNoteFor(null); toast.success('Note saved.'); load() }} /> : null}
      {addingWard ? <AddWardDialog onClose={() => setAddingWard(false)} onSaved={() => { setAddingWard(false); toast.success('Ward added.'); load() }} /> : null}
    </Page>
  )
}

function AssignDialog({ bed, onClose, onSaved }) {
  const [patient, setPatient] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    setError('')
    if (!patient) { setError('Choose a patient.'); return }
    setBusy(true)
    try {
      await api('/api/bed-assignments', { method: 'POST', body: { bedId: bed.id, patientId: patient.id } })
      onSaved()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return (
    <Dialog title={`Assign · Bed ${bed.label}`} icon={IconBed} onClose={onClose} footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Assign</Button></>}>
      {error ? <Alert kind="error">{error}</Alert> : null}
      {patient ? <div className="readonly row between"><span>{patient.fullName} · {patient.registrationNumber}</span><Button size="sm" variant="ghost" type="button" onClick={() => setPatient(null)}>Change</Button></div> : <PatientPicker onSelect={setPatient} />}
    </Dialog>
  )
}

function NoteDialog({ bed, onClose, onSaved }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    setError('')
    if (!note.trim()) { setError('Enter a note.'); return }
    setBusy(true)
    try {
      await api('/api/nursing-notes', { method: 'POST', body: { patientId: bed.patientId, note } })
      onSaved()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return (
    <Dialog title={`Nursing note · ${bed.patientName}`} onClose={onClose} footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Save note</Button></>}>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <Field label="Note" required><textarea value={note} onChange={(e) => setNote(e.target.value)} autoFocus /></Field>
    </Dialog>
  )
}

function AddWardDialog({ onClose, onSaved }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    setError('')
    if (!name.trim()) { setError('Enter the ward name.'); return }
    setBusy(true)
    try { await api('/api/wards', { method: 'POST', body: { name } }); onSaved() } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return (
    <Dialog title="Add ward" onClose={onClose} footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Save</Button></>}>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <Field label="Ward name" required><input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
    </Dialog>
  )
}

function AddBedButton({ wardId, onSaved }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="sm" icon={IconPlus} onClick={() => setOpen(true)}>Add bed</Button>
      {open ? <AddBedDialog wardId={wardId} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); onSaved() }} /> : null}
    </>
  )
}

function AddBedDialog({ wardId, onClose, onSaved }) {
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    setError('')
    if (!label.trim()) { setError('Enter a bed label.'); return }
    setBusy(true)
    try { await api('/api/beds', { method: 'POST', body: { wardId, label } }); onSaved() } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return (
    <Dialog title="Add bed" onClose={onClose} footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Save</Button></>}>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <Field label="Bed label" required hint="e.g. A-1"><input value={label} onChange={(e) => setLabel(e.target.value)} autoFocus /></Field>
    </Dialog>
  )
}