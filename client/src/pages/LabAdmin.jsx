import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth.jsx'
import { Alert, Badge, Button, Dialog, EmptyState, Field, LoadingState, Page, Table, useToast } from '../components.jsx'
import { IconFlask, IconPlus, IconEdit, IconTrash, IconChevronDown, IconChevronUp } from '../icons'

const SECTIONS = [
  ['categories', 'Categories'],
  ['tests', 'Tests'],
  ['parameters', 'Parameters'],
]

export function LabAdmin() {
  const { can } = useAuth()
  const toast = useToast()
  const [section, setSection] = useState('categories')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [categories, setCategories] = useState([])
  const [tests, setTests] = useState([])
  const [parameters, setParameters] = useState([])
  const [selectedCategory, setSelectedCategory] = useState(null)
  const [selectedTest, setSelectedTest] = useState(null)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({ name: '', displayOrder: 0 })
  const [catFilter, setCatFilter] = useState('')
  const [includeInactive, setIncludeInactive] = useState(false)

  async function load() {
    setBusy(true)
    setError('')
    try {
      if (section === 'categories') {
        const data = await api('/api/lab-categories')
        setCategories(data.categories)
      } else if (section === 'tests') {
        const params = new URLSearchParams()
        if (catFilter) params.set('categoryId', catFilter)
        if (includeInactive) params.set('includeInactive', 'true')
        const data = await api(`/api/lab-tests?${params.toString()}`)
        setTests(data.tests)
        const catData = await api('/api/lab-categories')
        setCategories(catData.categories)
      } else if (section === 'parameters') {
        if (selectedTest) {
          const data = await api(`/api/lab-tests/${selectedTest}`)
          setParameters(data.test.parameters || [])
        }
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => { load() }, [section, catFilter, includeInactive, selectedTest])

  function startEdit(item) {
    setEditing(item.id)
    setForm({ name: item.name, displayOrder: item.display_order || 0 })
  }

  function cancelEdit() {
    setEditing(null)
    setForm({ name: '', displayOrder: 0 })
  }

  async function submitEdit(event) {
    event.preventDefault()
    if (!form.name.trim()) { setError('Name is required.'); return }
    setBusy(true)
    try {
      if (section === 'categories') {
        if (editing) {
          await api(`/api/lab-categories/${editing}`, { method: 'PATCH', body: form })
        } else {
          await api('/api/lab-categories', { method: 'POST', body: form })
        }
      } else if (section === 'tests') {
        if (editing) {
          await api(`/api/lab-tests/${editing}`, { method: 'PATCH', body: { ...form, categoryId: selectedCategory, priceCents: Number(form.priceCents || 0), isPanel: form.isPanel === true } })
        } else {
          await api('/api/lab-tests', { method: 'POST', body: { ...form, categoryId: selectedCategory, priceCents: Number(form.priceCents || 0), isPanel: form.isPanel === true } })
        }
      } else if (section === 'parameters') {
        if (editing) {
          await api(`/api/lab-parameters/${editing}`, { method: 'PATCH', body: form })
        } else {
          await api('/api/lab-parameters', { method: 'POST', body: { ...form, testId: selectedTest } })
        }
      }
      toast.success(editing ? 'Updated.' : 'Created.')
      cancelEdit()
      load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function remove(id) {
    if (!confirm('Are you sure you want to delete this?')) return
    setBusy(true)
    try {
      if (section === 'categories') {
        await api(`/api/lab-categories/${id}`, { method: 'DELETE' })
      } else if (section === 'tests') {
        await api(`/api/lab-tests/${id}`, { method: 'DELETE' })
      } else if (section === 'parameters') {
        await api(`/api/lab-parameters/${id}`, { method: 'DELETE' })
      }
      toast.success('Deleted.')
      load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  function handleChange(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  function renderCategories() {
    return (
      <>
        <div className="row" style={{ marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
          <Button onClick={() => startEdit({ id: null, name: '', displayOrder: 0 })} icon={IconPlus} size="sm">
            Add Category
          </Button>
        </div>
        {error ? <Alert kind="error">{error}</Alert> : null}
        {busy ? <LoadingState /> : (
          <div className="card">
            <Table head={[
              { label: 'Name' },
              { label: 'Display Order', num: true },
              { label: 'Active', num: true },
              { label: '' },
            ]}>
              {categories.map((cat) => (
                <tr key={cat.id} style={{ opacity: cat.active ? 1 : 0.5 }}>
                  <td>
                    {editing === cat.id ? (
                      <form onSubmit={submitEdit} className="inline-form" style={{ width: '100%' }}>
                        <input value={form.name} onChange={(e) => handleChange('name', e.target.value)} style={{ width: '100%', minWidth: 150 }} />
                        <input type="number" value={form.displayOrder} onChange={(e) => handleChange('displayOrder', Number(e.target.value))} min="0" style={{ width: 80 }} />
                        <Button type="submit" size="sm" icon={IconCheck} loading={busy} />
                        <Button type="button" size="sm" variant="default" onClick={cancelEdit} disabled={busy}>Cancel</Button>
                      </form>
                    ) : (
                      cat.name
                    )}
                  </td>
                  <td className="num">
                    {editing === cat.id ? null : cat.display_order}
                  </td>
                  <td className="num">
                    {editing === cat.id ? null : <Badge status={cat.active ? 'verified' : 'cancelled'}>{cat.active ? 'Yes' : 'No'}</Badge>}
                  </td>
                  <td className="num">
                    {editing === cat.id ? null : (
                      <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                        {can('lab.manage') && <Button size="sm" icon={IconEdit} onClick={() => startEdit(cat)}>Edit</Button>}
                        {can('lab.manage') && <Button size="sm" variant="danger" icon={IconTrash} onClick={() => remove(cat.id)}>Delete</Button>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          </div>
        )}
      </>
    )
  }

  function renderTests() {
    const categoryOptions = categories.map((c) => ({ value: c.id, label: c.name }))
    const catSelect = catFilter ? categories.find((c) => c.id === catFilter)?.name || catFilter : 'All'

    return (
      <>
        <div className="row" style={{ marginBottom: 16, gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} style={{ minWidth: 180 }}>
            <option value="">All Categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} />
            <span>Include inactive</span>
          </label>
          <Button onClick={() => startEdit({ id: null, name: '', displayOrder: 0, priceCents: 0, isPanel: true })} icon={IconPlus} size="sm">
            Add Test
          </Button>
        </div>
        {error ? <Alert kind="error">{error}</Alert> : null}
        {busy ? <LoadingState /> : (
          <div className="card">
            <Table head={[
              { label: 'Category' },
              { label: 'Name' },
              { label: 'Short Name' },
              { label: 'Panel', num: true },
              { label: 'Price', num: true },
              { label: 'Display Order', num: true },
              { label: 'Active', num: true },
              { label: '' },
            ]}>
              {tests.map((test) => (
                <tr key={test.id} style={{ opacity: test.active ? 1 : 0.5 }}>
                  <td>
                    {editing === test.id ? (
                      <form onSubmit={submitEdit} className="inline-form" style={{ width: '100%' }}>
                        <select value={form.categoryId} onChange={(e) => handleChange('categoryId', Number(e.target.value))} style={{ width: '100%', minWidth: 150 }}>
                          {categoryOptions.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                        </select>
                        <input value={form.name} onChange={(e) => handleChange('name', e.target.value)} placeholder="Name" style={{ width: '100%', minWidth: 150 }} />
                        <input value={form.shortName || ''} onChange={(e) => handleChange('shortName', e.target.value)} placeholder="Short" style={{ width: 100 }} />
                        <input type="number" value={form.priceCents || 0} onChange={(e) => handleChange('priceCents', Number(e.target.value))} min="0" placeholder="Price" style={{ width: 100 }} />
                        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input type="checkbox" checked={form.isPanel} onChange={(e) => handleChange('isPanel', e.target.checked)} />
                          <span>Panel</span>
                        </label>
                        <input type="number" value={form.displayOrder} onChange={(e) => handleChange('displayOrder', Number(e.target.value))} min="0" style={{ width: 80 }} />
                        <Button type="submit" size="sm" icon={IconCheck} loading={busy} />
                        <Button type="button" size="sm" variant="default" onClick={cancelEdit} disabled={busy}>Cancel</Button>
                      </form>
                    ) : (
                      <>
                        <div className="sub">{test.category_name}</div>
                        <b>{test.name}</b>
                      </>
                    )}
                  </td>
                  <td>{editing === test.id ? null : test.short_name || '—'}</td>
                  <td className="num">
                    {editing === test.id ? null : (test.is_panel ? <Badge status="verified">Yes</Badge> : <Badge status="ordered">No</Badge>)}
                  </td>
                  <td className="num">
                    {editing === test.id ? null : `₹${(test.price_cents / 100).toFixed(2)}`}
                  </td>
                  <td className="num">{editing === test.id ? null : test.display_order}</td>
                  <td className="num">
                    {editing === test.id ? null : <Badge status={test.active ? 'verified' : 'cancelled'}>{test.active ? 'Yes' : 'No'}</Badge>}
                  </td>
                  <td className="num">
                    {editing === test.id ? null : (
                      <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                        {can('lab.manage') && <Button size="sm" icon={IconEdit} onClick={() => { setSelectedCategory(test.category_id); startEdit(test); }}>Edit</Button>}
                        {can('lab.manage') && <Button size="sm" variant="danger" icon={IconTrash} onClick={() => remove(test.id)}>Delete</Button>}
                        {!editing && <Button size="sm" icon={IconChevronDown} onClick={() => setSelectedTest(test.id)}>Params</Button>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          </div>
        )}
      </>
    )
  }

  function renderParameters() {
    if (!selectedTest) {
      return (
        <div className="card"><EmptyState icon={IconFlask} title="Select a test" message="Click the Params button on a test to manage its parameters." /></div>
      )
    }
    const test = tests.find((t) => t.id === selectedTest)
    return (
      <>
        <div className="row" style={{ marginBottom: 16, gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontWeight: 600 }}>Parameters for: {test?.name}</span>
          <Button onClick={() => setSelectedTest(null)} icon={IconChevronUp} size="sm" variant="default">Back to Tests</Button>
          <Button onClick={() => startEdit({ id: null, name: '', displayOrder: 0, unit: '', referenceMale: '', referenceFemale: '', referenceOther: '', isCalculated: false, calcFormula: '' })} icon={IconPlus} size="sm">
            Add Parameter
          </Button>
        </div>
        {error ? <Alert kind="error">{error}</Alert> : null}
        {busy ? <LoadingState /> : (
          <div className="card">
            <Table head={[
              { label: 'Name' },
              { label: 'Unit' },
              { label: 'Ref (Male)' },
              { label: 'Ref (Female)' },
              { label: 'Ref (Other)' },
              { label: 'Calculated', num: true },
              { label: 'Formula' },
              { label: 'Display Order', num: true },
              { label: '' },
            ]}>
              {parameters.map((param) => (
                <tr key={param.id}>
                  <td>
                    {editing === param.id ? (
                      <form onSubmit={submitEdit} className="inline-form" style={{ width: '100%' }}>
                        <input value={form.name} onChange={(e) => handleChange('name', e.target.value)} placeholder="Name" style={{ width: '100%', minWidth: 150 }} />
                        <input value={form.unit || ''} onChange={(e) => handleChange('unit', e.target.value)} placeholder="Unit" style={{ width: 80 }} />
                        <input value={form.referenceMale || ''} onChange={(e) => handleChange('referenceMale', e.target.value)} placeholder="Male" style={{ width: 100 }} />
                        <input value={form.referenceFemale || ''} onChange={(e) => handleChange('referenceFemale', e.target.value)} placeholder="Female" style={{ width: 100 }} />
                        <input value={form.referenceOther || ''} onChange={(e) => handleChange('referenceOther', e.target.value)} placeholder="Other" style={{ width: 100 }} />
                        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input type="checkbox" checked={form.isCalculated} onChange={(e) => handleChange('isCalculated', e.target.checked)} />
                          <span>Calc</span>
                        </label>
                        <input value={form.calcFormula || ''} onChange={(e) => handleChange('calcFormula', e.target.value)} placeholder="Formula" style={{ width: 120 }} />
                        <input type="number" value={form.displayOrder} onChange={(e) => handleChange('displayOrder', Number(e.target.value))} min="0" style={{ width: 80 }} />
                        <Button type="submit" size="sm" icon={IconCheck} loading={busy} />
                        <Button type="button" size="sm" variant="default" onClick={cancelEdit} disabled={busy}>Cancel</Button>
                      </form>
                    ) : (
                      <b>{param.name}</b>
                    )}
                  </td>
                  <td>{editing === param.id ? null : param.unit || '—'}</td>
                  <td>{editing === param.id ? null : param.reference_male || '—'}</td>
                  <td>{editing === param.id ? null : param.reference_female || '—'}</td>
                  <td>{editing === param.id ? null : param.reference_other || '—'}</td>
                  <td className="num">
                    {editing === param.id ? null : (param.is_calculated ? <Badge status="verified">Yes</Badge> : <Badge status="ordered">No</Badge>)}
                  </td>
                  <td>{editing === param.id ? null : param.calc_formula || '—'}</td>
                  <td className="num">{editing === param.id ? null : param.display_order}</td>
                  <td className="num">
                    {editing === param.id ? null : (
                      <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                        {can('lab.manage') && <Button size="sm" icon={IconEdit} onClick={() => startEdit(param)}>Edit</Button>}
                        {can('lab.manage') && <Button size="sm" variant="danger" icon={IconTrash} onClick={() => remove(param.id)}>Delete</Button>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          </div>
        )}
      </>
    )
  }

  return (
    <Page title="Lab Admin" intro="Manage test categories, tests, and parameters.">
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="row" style={{ gap: 8 }}>
          {SECTIONS.map(([key, label]) => (
            <Button
              key={key}
              size="sm"
              variant={section === key ? 'primary' : 'default'}
              onClick={() => { setSection(key); setSelectedTest(null); setSelectedCategory(null); cancelEdit(); }}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      {section === 'categories' && renderCategories()}
      {section === 'tests' && renderTests()}
      {section === 'parameters' && renderParameters()}
    </Page>
  )
}