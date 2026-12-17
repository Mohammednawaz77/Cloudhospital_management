import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { Alert, Button, LoadingState } from '../components.jsx'
import { IconChevronLeft, IconPrint } from '../icons'
import { money, paymentLabel } from '../format'

function dateOnly(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

function ageText(patient) {
  if (patient.ageYears == null) return '—'
  return `${patient.ageYears} yrs`
}

export function PrintSheet() {
  const { id } = useParams()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    setLoading(true)
    api(`/api/visits/${id}`)
      .then((res) => { if (active) setData(res) })
      .catch((err) => { if (active) setError(err.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [id])

  if (loading) return <div className="print-page"><LoadingState label="Preparing the sheet…" /></div>
  if (error) return <div className="print-page"><div style={{ width: 'min(200mm,100%)', margin: '0 auto' }}><Alert kind="error">{error}</Alert></div></div>

  const { hospital, patient, doctor, visit } = data
  const currency = hospital.currencyLabel || ''

  return (
    <div className="print-page">
      <div className="print-toolbar no-print">
        <Link to="/reception/search" className="btn btn-sm"><IconChevronLeft width={16} height={16} /> Back</Link>
        <span className="pt-title">Patient sheet · {patient.registrationNumber}</span>
        <Button variant="green" icon={IconPrint} onClick={() => window.print()}>Print</Button>
      </div>

      <div className="sheet">
        <div className="sheet-head">
          <h1>{hospital.name || 'Hospital'}</h1>
          {hospital.address ? <p className="sh-sub">{hospital.address}</p> : null}
          {hospital.phone || hospital.email ? (
            <p className="sh-contact">
              {[hospital.phone ? `Tel: ${hospital.phone}` : '', hospital.email || ''].filter(Boolean).join('   ·   ')}
            </p>
          ) : null}
        </div>

        <div className="sheet-meta">
          <div><strong>Patient name:</strong><span className="val">{patient.fullName}</span></div>
          <div><strong>Patient ID:</strong><span className="val">{patient.registrationNumber}</span></div>
          <div><strong>Age:</strong><span className="val">{ageText(patient)}</span></div>
          <div><strong>Gender:</strong><span className="val">{patient.gender}</span></div>
          <div><strong>Mobile:</strong><span className="val">{patient.mobile}</span></div>
          <div><strong>Registration date:</strong><span className="val">{dateOnly(patient.createdAt)}</span></div>
          <div><strong>Doctor:</strong><span className="val">{doctor.fullName}</span></div>
          <div><strong>Department:</strong><span className="val">{doctor.departmentName}</span></div>
          <div><strong>Consultation fee:</strong><span className="val">{money(visit.consultationFeeCents, currency)}</span></div>
          <div><strong>Payment:</strong><span className="val">{paymentLabel(visit.paymentStatus)}</span></div>
        </div>

        <div className="rx">
          <h2>DOCTOR&apos;S PRESCRIPTION</h2>
          <div className="rx-lines" />
        </div>

        <div className="sheet-foot">
          <div>Date: {dateOnly(visit.visitAt)}</div>
          <div className="sig"><div className="line">Doctor&apos;s signature</div></div>
        </div>
      </div>
    </div>
  )
}