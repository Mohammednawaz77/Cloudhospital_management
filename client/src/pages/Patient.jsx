import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth.jsx'
import { Alert, Badge, Button, EmptyState, LoadingState, Page } from '../components.jsx'
import { IconFile, IconPrint, IconUsers } from '../icons'
import { ageLabel, money, paymentLabel, when } from '../format'

export function PatientDetail() {
  const { id } = useParams()
  const { user, hospital } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const currency = hospital.currencyLabel || ''
  const canPrint = user.permissions.includes('visits.read')

  useEffect(() => {
    let active = true
    setLoading(true)
    api(`/api/patients/${id}`)
      .then((res) => { if (active) setData(res) })
      .catch((err) => { if (active) setError(err.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [id])

  if (loading) return <Page title="Patient"><LoadingState /></Page>
  if (error) return <Page title="Patient"><Alert kind="error">{error}</Alert></Page>

  const { patient, visits, labOrders } = data

  return (
    <Page
      title={patient.fullName}
      intro={`${patient.registrationNumber} · ${patient.mobile}`}
      actions={<Link to="/reception/search" className="btn">Back to search</Link>}
    >
      <div className="two-col">
        <div className="stack">
          <div className="card">
            <div className="section-title">Patient details</div>
            <dl className="kv">
              <dt>Patient ID</dt><dd>{patient.registrationNumber}</dd>
              <dt>Age</dt><dd>{ageLabel(patient)}</dd>
              <dt>Gender</dt><dd>{patient.gender}</dd>
              <dt>Mobile</dt><dd>{patient.mobile}</dd>
              {patient.address ? <><dt>Address</dt><dd>{patient.address}</dd></> : null}
              <dt>Registered</dt><dd>{when(patient.createdAt)}</dd>
            </dl>
          </div>

          <div className="card">
            <div className="section-title">Visit history</div>
            {visits.length === 0 ? (
              <EmptyState icon={IconUsers} title="No visits yet" message="This patient has not visited a doctor." />
            ) : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Doctor</th><th>Fee</th><th>Payment</th>{canPrint ? <th></th> : null}</tr></thead>
                  <tbody>
                    {visits.map((v) => (
                      <tr key={v.id}>
                        <td>{when(v.visitAt)}</td>
                        <td><b>{v.doctorName}</b><div className="sub">{v.departmentName}</div></td>
                        <td>{money(v.consultationFeeCents, currency)}</td>
                        <td><Badge status={v.paymentStatus}>{paymentLabel(v.paymentStatus)}</Badge></td>
                        {canPrint ? <td className="num"><Link className="btn btn-sm" to={`/visits/${v.id}/print`}><IconPrint width={15} height={15} /> Print</Link></td> : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="card">
          <div className="section-title">Lab reports</div>
          {labOrders && labOrders.length > 0 ? (
            <div className="stack">
              {labOrders.map((o) => (
                <div key={o.id} className="card" style={{ boxShadow: 'none' }}>
                  <div className="row between">
                    <b>{o.testName}</b>
                    <Badge status={o.status}>{o.status}</Badge>
                  </div>
                  <div className="muted" style={{ fontSize: '0.84rem', marginTop: 4 }}>{when(o.createdAt)}</div>
                  {o.resultText ? <p style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>{o.resultText}</p> : <p className="muted" style={{ margin: '8px 0 0' }}>No result entered yet.</p>}
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={IconFile} title="No lab reports" message="There are no lab orders for this patient." />
          )}
        </div>
      </div>
    </Page>
  )
}