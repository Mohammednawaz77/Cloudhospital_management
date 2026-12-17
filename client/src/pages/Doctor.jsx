import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { Alert, Badge, Button, EmptyState, LoadingState, Page } from '../components.jsx'
import { IconCalendar, IconUsers } from '../icons'
import { todayInput, when } from '../format'

export function DoctorPatients() {
  const [items, setItems] = useState([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')

  async function load(nextPage = 1) {
    setBusy(true)
    setError('')
    try {
      const data = await api(`/api/doctor/patients?page=${nextPage}`)
      setItems(data.items)
      setHasMore(data.hasMore)
      setPage(nextPage)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => { load(1) /* eslint-disable-next-line */ }, [])

  return (
    <Page title="My patients" intro="People who have visited you.">
      {error ? <Alert kind="error">{error}</Alert> : null}
      {busy ? <LoadingState /> : null}
      {!busy && items.length === 0 && !error ? (
        <div className="card"><EmptyState icon={IconUsers} title="No patients yet" message="Patients appear here after you see them." /></div>
      ) : null}
      {!busy && items.length > 0 ? (
        <>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Patient</th><th>Patient ID</th><th>Age / Gender</th><th>Mobile</th><th>Last visit</th><th></th></tr></thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.id}>
                    <td><b>{p.fullName}</b></td>
                    <td className="mono">{p.registrationNumber}</td>
                    <td>{p.ageYears ?? '—'} · {p.gender}</td>
                    <td>{p.mobile}</td>
                    <td>{when(p.lastVisit)}</td>
                    <td className="num"><Link className="btn btn-sm" to={`/patients/${p.id}`}>Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <Button size="sm" disabled={page <= 1} onClick={() => load(page - 1)}>Previous</Button>
            <span className="muted">Page {page}</span>
            <Button size="sm" disabled={!hasMore} onClick={() => load(page + 1)}>Next</Button>
          </div>
        </>
      ) : null}
    </Page>
  )
}

export function DoctorToday() {
  const [day, setDay] = useState(todayInput())
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')

  async function load() {
    setBusy(true)
    setError('')
    try {
      const data = await api(`/api/appointments?day=${day}`)
      setRows(data.appointments)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => { load() /* eslint-disable-next-line */ }, [day])

  return (
    <Page title="Appointments" intro="The bookings for the selected day.">
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="inline-form">
          <label style={{ fontWeight: 600 }}>Day</label>
          <input type="date" value={day} onChange={(e) => setDay(e.target.value)} style={{ maxWidth: 200 }} />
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
            <thead><tr><th>Time</th><th>Patient</th><th>Status</th><th>Reason</th><th></th></tr></thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td>{when(a.appointmentAt)}</td>
                  <td><b>{a.patientName}</b><div className="sub">{a.registrationNumber} · {a.mobile}</div></td>
                  <td><Badge status={a.status}>{a.status}</Badge></td>
                  <td>{a.reason || '—'}</td>
                  <td className="num"><Link className="btn btn-sm" to={`/patients/${a.patientId}`}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </Page>
  )
}