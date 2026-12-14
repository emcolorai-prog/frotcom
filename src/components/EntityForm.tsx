import { useState } from 'react'
import { Button, Field, Input, Modal, Select, Textarea } from './ui'

export interface FieldDef {
  key: string
  label: string
  type?: 'text' | 'number' | 'date' | 'select' | 'textarea' | 'tel' | 'email'
  options?: { value: string; label: string }[]
  required?: boolean
  wide?: boolean
  hint?: string
  placeholder?: string
  section?: string
}

/** Generic add/edit dialog driven by a list of fields. */
export function EntityForm<T extends Record<string, any>>({ title, fields, initial, onSave, onClose, onDelete, saveLabel }: {
  title: string
  fields: FieldDef[]
  initial: Partial<T>
  onSave: (v: T) => void
  onClose: () => void
  onDelete?: () => void
  saveLabel?: string
}) {
  const [v, setV] = useState<Record<string, any>>(() => {
    const o: Record<string, any> = { ...initial }
    for (const f of fields) if (f.type === 'date' && o[f.key]) o[f.key] = String(o[f.key]).slice(0, 10)
    return o
  })
  const [error, setError] = useState('')

  function save() {
    const missing = fields.filter((f) => f.required && (v[f.key] === undefined || v[f.key] === ''))
    if (missing.length) return setError(`Fill in ${missing.map((m) => m.label.toLowerCase()).join(', ')}.`)
    const out: Record<string, any> = { ...v }
    for (const f of fields) {
      if (f.type === 'number') out[f.key] = v[f.key] === '' || v[f.key] === undefined ? undefined : Number(v[f.key])
      else if (typeof v[f.key] === 'string') out[f.key] = v[f.key].trim() || undefined
    }
    onSave(out as T)
    onClose()
  }

  let lastSection: string | undefined
  return (
    <Modal
      title={title}
      onClose={onClose}
      width={680}
      footer={<>
        {onDelete && <Button variant="danger" className="mr-auto" onClick={() => { onDelete(); onClose() }}>Delete</Button>}
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save}>{saveLabel ?? 'Save'}</Button>
      </>}
    >
      <div className="grid sm:grid-cols-2 gap-4">
        {fields.map((f) => {
          const header = f.section && f.section !== lastSection ? f.section : undefined
          lastSection = f.section ?? lastSection
          const common = { value: v[f.key] ?? '', onChange: (e: any) => setV((p) => ({ ...p, [f.key]: e.target.value })), placeholder: f.placeholder }
          return (
            <div key={f.key} className={f.wide || f.type === 'textarea' ? 'sm:col-span-2' : ''}>
              {header && <div className="font-cond font-semibold text-[15px] mb-2 mt-1 pt-3 border-t border-line-soft">{header}</div>}
              <Field label={f.label} required={f.required} hint={f.hint}>
                {f.type === 'select' ? (
                  <Select {...common}>
                    {!f.required && <option value="">None</option>}
                    {f.required && !v[f.key] && <option value="">Choose…</option>}
                    {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                ) : f.type === 'textarea' ? (
                  <Textarea {...common} />
                ) : (
                  <Input type={f.type ?? 'text'} step={f.type === 'number' ? 'any' : undefined} {...common} />
                )}
              </Field>
            </div>
          )
        })}
      </div>
      {error && <p role="alert" className="text-red font-semibold text-[13.5px] mt-3">{error}</p>}
    </Modal>
  )
}
