import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth.jsx'
import {
  Alert, Badge, Button, EmptyState, Field, LoadingState, Page, PatientPicker, useToast,
} from '../components.jsx'
import { IconCalendar, IconCheck, IconPrint, IconSearch, IconUserPlus } from '../icons'
import { ageLabel, money, paymentLabel, todayInput, when } from '../format'

const GENDERS = ['Female', 'Male', 'Other']

export function RegisterPatient() {
  const { hospital } = useAuth()
  const toast = useToast()
  const currency = hospital.currencyLabel || ''
  const [doctors, setDoctors] = useState([])
  const [loadingDoctors, setLoadingDoctors] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [form, setForm] = useState({
    fullName: '', dateOfBirth: '', ageYears: '', gender: '', mobile: '', address: '',
    doctorId: '', consultationFee: '', paymentStatus: 'unpaid', paymentMethod: 'Cash',
  })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)

  useEffect(() => {
    let active = true
    api('/api/doctors')
      .then((data) => { if (active) setDoctors(data.doctors) })
      .catch((err) => { if (active) setLoadError(err.message) })
      .finally(() => { if (active) setLoadingDoctors(false) })
    return () => { active = false }
  }, [])

  const selectedDoctor = useMemo(
    () => doctors.find((d) => String(d.id) === String(form.doctorId)),
    [doctors, form.doctorId],
  )

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }))
    setErrors((e) => ({ ...e, [field]: undefined }))
  }

  function chooseDoctor(id) {
    const doctor = doctors.find((d) => String(d.id) === String(id))
    setForm((f) => ({
      ...f,
      doctorId: id,
      consultationFee: doctor ? (doctor.consultationFeeCents / 100).toFixed(2) : '',
    }))
    setErrors((e) => ({ ...e, doctorId: undefined, consultationFee: undefined }))
  }

  function validate() {
    const e = {}
    if (!form.fullName.trim()) e.fullName = "Enter the patient's full name."
    if (!form.gender) e.gender = 'Choose a gender.'
    if (!form.mobile.trim()) e.mobile = 'Enter a mobile number.'
    if (!form.dateOfBirth && form.ageYears === '') e.ageYears = 'Enter a date of birth or an age.'
    if (!form.doctorId) e.doctorId = 'Select a doctor.'
    if (form.consultationFee === '' || Number.isNaN(Number(form.consultationFee))) e.consultationFee = 'Enter the consultation fee.'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    if (!validate()) return
    setBusy(true)
    const body = {
      fullName: form.fullName,
      gender: form.gender,
      mobile: form.mobile,
      address: form.address,
      doctorId: Number(form.doctorId),
      consultationFee: form.consultationFee,
      paymentStatus: form.paymentStatus,
      paymentMethod: form.paymentStatus === 'paid' ? form.paymentMethod : '',
      ...(form.dateOfBirth ? { dateOfBirth: form.dateOfBirth } : { ageYears: Number(form.ageYears) }),
    }
    try {
      const data = await api('/api/patients', { method: 'POST', body })
      setResult(data)
      toast.success(`Patient ${data.patient.registrationNumber} registered.`)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      if (err.status === 409 && err.data?.patient) {
        setErrors({ form: err.message })
        toast.error(err.message)
      } else {
        setErrors({ form: err.message || 'Could not register the patient.' })
      }
    } finally {
      setBusy(false)
    }
  }

  function reset() {
    setResult(null)
    setForm({ fullName: '', dateOfBirth: '', ageYears: '', gender: '', mobile: '', address: '', doctorId: '', consultationFee: '', paymentStatus: 'unpaid', paymentMethod: 'Cash' })
    setErrors({})
  }

  if (result) {
    return <VisitSummary result={result} currency={currency} onReset={reset} />
  }

  return (
    <Page title="Register patient" intro="Enter the patient, choose the doctor, confirm the fee, then print one sheet.">
      <form className="card card-pad-lg" onSubmit={submit} style={{ maxWidth: 780 }}>
        {errors.form ? <Alert kind="error">{errors.form}</Alert> : null}
        {loadError ? <Alert kind="error">{loadError}</Alert> : null}

        <div className="section-title">Patient information</div>
        <div className="form">
          <Field label="Full name" required error={errors.fullName}>
            <input value={form.fullName} onChange={(e) => set('fullName', e.target.value)} placeholder="As written on the patient's ID" autoFocus />
          </Field>
          <div className="form-row">
            <Field label="Date of birth" hint="Or enter an age instead.">
              <input type="date" value={form.dateOfBirth} max={todayInput()} onChange={(e) => set('dateOfBirth', e.target.value)} />
            </Field>
            <Field label="Age" error={errors.ageYears} hint="Used if no date of birth.">
              <input type="number" min="0" max="130" value={form.ageYears} onChange={(e) => set('ageYears', e.target.value)} placeholder="Years" />
            </Field>
          </div>
          <div className="form-row">
            <Field label="Gender" required error={errors.gender}>
              <select value={form.gender} onChange={(e) => set('gender', e.target.value)}>
                <option value="">Select gender</option>
                {GENDERS.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </Field>
            <Field label="Mobile number" required error={errors.mobile}>
              <input inputMode="tel" value={form.mobile} onChange={(e) => set('mobile', e.target.value)} placeholder="e.g. 9876543210" />
            </Field>
          </div>
          <Field label="Address" hint="Optional.">
            <input value={form.address} onChange={(e) => set('address', e.target.value)} placeholder="Street, area, city" />
          </Field>
        </div>

        <hr className="divider" style={{ margin: '20px 0' }} />
        <div className="section-title">Visit information</div>
        <div className="form">
          <Field label="Doctor" required error={errors.doctorId}>
            <select value={form.doctorId} onChange={(e) => chooseDoctor(e.target.value)} disabled={loadingDoctors}>
              <option value="">{loadingDoctors ? 'Loading doctors…' : 'Select a doctor'}</option>
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>{d.fullName} — {d.departmentName}</option>
              ))}
            </select>
          </Field>
          <div className="form-row">
            <Field label="Department">
              <div className="readonly">{selectedDoctor ? selectedDoctor.departmentName : '—'}</div>
            </Field>
            <Field label="Consultation fee" required error={errors.consultationFee} hint={currency ? `In ${currency}. Confirm or adjust.` : 'Confirm or adjust.'}>
              <input inputMode="decimal" value={form.consultationFee} onChange={(e) => set('consultationFee', e.target.value)} placeholder="0.00" />
            </Field>
          </div>
          <div className="form-row">
            <Field label="Payment status">
              <select value={form.paymentStatus} onChange={(e) => set('paymentStatus', e.target.value)}>
                <option value="unpaid">Unpaid</option>
                <option value="paid">Paid</option>
              </select>
            </Field>
            {form.paymentStatus === 'paid' ? (
              <Field label="Payment method">
                <select value={form.paymentMethod} onChange={(e) => set('paymentMethod', e.target.value)}>
                  <option value="Cash">Cash</option>
                  <option value="Card">Card</option>
                </select>
              </Field>
            ) : <Field label="Payment method"><div className="readonly">—</div></Field>}
          </div>
        </div>

        <div className="actions" style={{ marginTop: 24 }}>
          <Button type="submit" variant="primary" size="lg" loading={busy} icon={IconUserPlus} disabled={loadingDoctors}>
            Save &amp; open print sheet
          </Button>
          <Button type="button" onClick={reset} disabled={busy}>Clear</Button>
        </div>
      </form>
    </Page>
  )
}

function VisitSummary({ result, currency, onReset }) {
  const { patient, visit } = result
  return (
    <Page title="Patient registered" intro="Hand this sheet to the patient. The doctor writes the prescription in the blank area.">
      <div className="card card-pad-lg" style={{ maxWidth: 620 }}>
        <div className="row between" style={{ marginBottom: 18 }}>
          <div className="row">
            <span className="sc-icon" style={{ width: 44, height: 44, borderRadius: 12, background: 'var(--green-soft)', color: 'var(--green)', display: 'grid', placeItems: 'center' }}>
              <IconCheck width={24} height={24} />
            </span>
            <div>
              <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{patient.fullName}</div>
              <div className="muted">{patient.registrationNumber}</div>
            </div>
          </div>
          <Badge status={visit.paymentStatus}>{paymentLabel(visit.paymentStatus)}</Badge>
        </div>

        <dl className="kv" style={{ marginBottom: 22 }}>
          <dt>Patient ID</dt><dd>{patient.registrationNumber}</dd>
          <dt>Age / Gender</dt><dd>{ageLabel(patient)} · {patient.gender}</dd>
          <dt>Mobile</dt><dd>{patient.mobile}</dd>
          <dt>Doctor</dt><dd>{visit.doctorName}</dd>
          <dt>Department</dt><dd>{visit.departmentName}</dd>
          <dt>Consultation fee</dt><dd>{money(visit.consultationFeeCents, currency)}</dd>
          <dt>Visit time</dt><dd>{when(visit.visitAt)}</dd>
        </dl>

        <div className="actions">
          <Link to={`/visits/${visit.id}/print`} className="btn btn-print" style={{ textDecoration: 'none' }}>
            <IconPrint width={20} height={20} /> Print patient sheet
          </Link>
          <Button onClick={onReset} icon={IconUserPlus}>Register another</Button>
          <Link to="/reception/search" className="btn">Patient search</Link>
        </div>
      </div>
    </Page>
  )
}

export function SearchPatients() {
  const [query, setQuery] = useState('')
  const [items, setItems] = useState([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [searched, setSearched] = useState(false)

  async function run(q, nextPage = 1) {
    setBusy(true)
    setError('')
    try {
      const data = await api(`/api/patients?q=${encodeURIComponent(q)}&page=${nextPage}`)
      setItems(data.items)
      setHasMore(data.hasMore)
      setPage(nextPage)
      setSearched(true)
    } catch (err) {
      setError(err.message)
      setItems([])
    } finally {
      setBusy(false)
    }
  }

  function submit(event) {
    event.preventDefault()
    run(query.trim(), 1)
  }

  return (
    <Page title="Patient search" intro="Find a patient by name, mobile number, or patient ID.">
      <form className="inline-form" onSubmit={submit} style={{ marginBottom: 18 }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, mobile, or patient ID" aria-label="Search patients" autoFocus />
        <Button type="submit" variant="primary" loading={busy} icon={IconSearch}>Search</Button>
      </form>

      {error ? <Alert kind="error">{error}</Alert> : null}

      {busy ? <LoadingState /> : null}

      {!busy && searched && items.length === 0 && !error ? (
        <div className="card"><EmptyState icon={IconSearch} title="No patients found" message="Try a different name, mobile number, or patient ID." /></div>
      ) : null}

      {!busy && items.length > 0 ? (
        <>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Patient</th><th>Patient ID</th><th>Age / Gender</th><th>Mobile</th><th></th></tr></thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.id}>
                    <td><b>{p.fullName}</b></td>
                    <td className="mono">{p.registrationNumber}</td>
                    <td>{ageLabel(p)} · {p.gender}</td>
                    <td>{p.mobile}</td>
                    <td className="num"><Link className="btn btn-sm" to={`/patients/${p.id}`}>View</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <Button size="sm" disabled={page <= 1} onClick={() => run(query.trim(), page - 1)}>Previous</Button>
            <span className="muted">Page {page}</span>
            <Button size="sm" disabled={!hasMore} onClick={() => run(query.trim(), page + 1)}>Next</Button>
          </div>
        </>
      ) : null}
    </Page>
  )
}

export function Appointments() {
  const { user } = useAuth()
  const toast = useToast()
  const isDoctor = user.role === 'doctor'
  const [day, setDay] = useState(todayInput())
  const [doctorId, setDoctorId] = useState('')
  const [doctors, setDoctors] = useState([])
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const [showForm, setShowForm] = useState(false)

  useEffect(() => {
    if (!isDoctor) api('/api/doctors').then((d) => setDoctors(d.doctors)).catch(() => {})
  }, [isDoctor])

  async function load() {
    setBusy(true)
    setError('')
    try {
      const qs = new URLSearchParams({ day })
      if (!isDoctor && doctorId) qs.set('doctorId', doctorId)
      const data = await api(`/api/appointments?${qs.toString()}`)
      setRows(data.appointments)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => { load() /* eslint-disable-next-line */ }, [day, doctorId])

  async function setStatus(id, status) {
    try {
      await api(`/api/appointments/${id}`, { method: 'PATCH', body: { status } })
      toast.success('Appointment updated.')
      load()
    } catch (err) {
      toast.error(err.message)
    }
  }

  return (
    <Page
      title="Appointments"
      intro="See who is expected and book a doctor for a patient."
      actions={!isDoctor ? <Button variant="primary" icon={IconCalendar} onClick={() => setShowForm(true)}>New appointment</Button> : null}
    >
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="inline-form">
          <Field label="Day" style={{ minWidth: 180 }}>
            <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
          </Field>
          {!isDoctor ? (
            <Field label="Doctor" style={{ minWidth: 220 }}>
              <select value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
                <option value="">All doctors</option>
                {doctors.map((d) => <option key={d.id} value={d.id}>{d.fullName}</option>)}
              </select>
            </Field>
          ) : null}
          <Button onClick={load} loading={busy}>Refresh</Button>
        </div>
      </div>

      {error ? <Alert kind="error">{error}</Alert> : null}
      {busy ? <LoadingState /> : null}

      {!busy && rows.length === 0 && !error ? (
        <div className="card"><EmptyState icon={IconCalendar} title="No appointments" message="Nothing is booked for this day." /></div>
      ) : null}

      {!busy && rows.length > 0 ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Time</th><th>Patient</th><th>Doctor</th><th>Status</th><th>Reason</th><th></th></tr></thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td>{when(a.appointmentAt)}</td>
                  <td><b>{a.patientName}</b><div className="sub">{a.registrationNumber} · {a.mobile}</div></td>
                  <td>{a.doctorName}</td>
                  <td><Badge status={a.status}>{a.status}</Badge></td>
                  <td>{a.reason || '—'}</td>
                  <td className="num">
                    {a.status === 'scheduled' ? (
                      <div className="row" style={{ justifyContent: 'flex-end' }}>
                        <Button size="sm" variant="green" onClick={() => setStatus(a.id, 'completed')}>Complete</Button>
                        <Button size="sm" variant="danger" onClick={() => setStatus(a.id, 'cancelled')}>Cancel</Button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {showForm ? <AppointmentForm doctors={doctors} onClose={() => setShowForm(false)} onSaved={() => { setShowForm(false); load(); toast.success('Appointment booked.') }} /> : null}
    </Page>
  )
}

function AppointmentForm({ doctors, onClose, onSaved }) {
  const [patient, setPatient] = useState(null)
  const [doctorId, setDoctorId] = useState('')
  const [when, setWhen] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    setError('')
    if (!patient) { setError('Choose a patient.'); return }
    if (!doctorId) { setError('Choose a doctor.'); return }
    if (!when) { setError('Choose a date and time.'); return }
    setBusy(true)
    try {
      await api('/api/appointments', { method: 'POST', body: { patientId: patient.id, doctorId: Number(doctorId), appointmentAt: new Date(when).toISOString(), reason } })
      onSaved()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="overlay no-print" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dialog" role="dialog" aria-modal="true" style={{ width: 'min(560px, 100%)' }}>
        <div className="dialog-head"><h3>New appointment</h3></div>
        <form onSubmit={submit}>
          <div className="dialog-body">
            {error ? <Alert kind="error">{error}</Alert> : null}
            <Field label="Patient" required>
              {patient ? (
                <div className="readonly row between">
                  <span>{patient.fullName} · {patient.registrationNumber}</span>
                  <Button size="sm" variant="ghost" type="button" onClick={() => setPatient(null)}>Change</Button>
                </div>
              ) : (
                <PatientPicker onSelect={setPatient} />
              )}
            </Field>
            <Field label="Doctor" required>
              <select value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
                <option value="">Select a doctor</option>
                {doctors.map((d) => <option key={d.id} value={d.id}>{d.fullName} — {d.departmentName}</option>)}
              </select>
            </Field>
            <Field label="Date and time" required>
              <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
            </Field>
            <Field label="Reason" hint="Optional.">
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Follow-up" />
            </Field>
          </div>
          <div className="dialog-foot">
            <Button type="button" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" variant="primary" loading={busy}>Book</Button>
          </div>
        </form>
      </div>
    </div>
  )
}