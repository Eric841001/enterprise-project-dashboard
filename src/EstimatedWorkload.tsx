import { useCallback, useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { estimatePercent } from './lib/estimates'
import type { Project, Resource } from './types'

type Estimate = { id: string; resource_id: string; project_id: string; month: string; estimated_hours: number; available_hours: number; basis: string; source_reference: string }
type Props = { resources: Resource[]; projects: Project[]; year: number; month: number; onSaved?: () => void }

export function EstimatedWorkload({ resources, projects, year, month, onSaved }: Props) {
  const monthKey = `${year}-${String(month).padStart(2, '0')}-01`
  const [rows, setRows] = useState<Estimate[]>([])
  const [error, setError] = useState('')
  const [resourceId, setResourceId] = useState('')
  const [projectId, setProjectId] = useState('')
  const [hours, setHours] = useState('')
  const [capacity, setCapacity] = useState('')
  const [basis, setBasis] = useState('')
  const [source, setSource] = useState('')
  const [saving, setSaving] = useState(false)
  const refresh = useCallback(async () => {
    if (!supabase) return
    const result = await supabase.from('workload_estimates').select('*').eq('month', monthKey)
    if (result.error) { setError(`추정값을 불러오지 못했습니다: ${result.error.message}`); return }
    setError(''); setRows((result.data ?? []) as Estimate[])
  }, [monthKey])
  useEffect(() => { void refresh() }, [refresh])
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const h = Number(hours), c = Number(capacity)
    if (!supabase || !resourceId || !projectId || !basis.trim() || !source.trim() || estimatePercent(h, c) === null) { setError('인력, 업무, 시간, 기준시간, 산정 근거와 출처를 확인해 주세요.'); return }
    setSaving(true)
    const result = await supabase.from('workload_estimates').upsert({ resource_id: resourceId, project_id: projectId, month: monthKey, estimated_hours: h, available_hours: c, basis: basis.trim(), source_reference: source.trim() }, { onConflict: 'resource_id,project_id,month' })
    setSaving(false)
    if (result.error) { setError(`저장하지 못했습니다: ${result.error.message}`); return }
    setHours(''); setBasis(''); setSource(''); await refresh(); onSaved?.()
  }
  return <section className="estimate-panel" aria-label="월별 추정 투입률">
    <details className="estimate-disclosure"><summary><span><strong>추정 투입률 근거</strong><small>{monthKey.slice(0, 7)} · {rows.length}건</small></span><span>상세 보기</span></summary>
    <p>확인된 업무의 추정시간을 기준 근무시간으로 나눈 부분 수치입니다. 실제 공수와 다를 수 있으며 업무 간 중복이 있을 수 있습니다.</p>
    {error && <p role="alert">{error}</p>}
    <table><thead><tr><th>인력</th><th>업무</th><th>추정</th><th>시간 / 기준</th><th>산정 근거</th><th>출처</th></tr></thead><tbody>
      {rows.map(row => <tr key={row.id}><td>{resources.find(r => r.id === row.resource_id)?.name ?? '미확인'}</td><td>{projects.find(p => p.id === row.project_id)?.name ?? '미확인'}</td><td>추정 {estimatePercent(row.estimated_hours, row.available_hours)}%</td><td>{row.estimated_hours}시간 / {row.available_hours}시간</td><td>{row.basis}</td><td>{row.source_reference}</td></tr>)}
    </tbody></table>
    {!rows.length && <p>등록된 추정값이 없습니다.</p>}
    <details><summary>추정값 입력</summary><form onSubmit={save}>
      <label>인력<select value={resourceId} onChange={e => setResourceId(e.target.value)} required><option value="">선택</option>{resources.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      <label>업무<select value={projectId} onChange={e => setProjectId(e.target.value)} required><option value="">선택</option>{projects.map(p => <option key={p.id} value={p.id}>{p.customer} · {p.name}</option>)}</select></label>
      <label>월 예상 작업시간<input type="number" min="0" step="0.5" value={hours} onChange={e => setHours(e.target.value)} required /></label>
      <label>같은 달 기준 근무시간<input type="number" min="0.5" step="0.5" value={capacity} onChange={e => setCapacity(e.target.value)} required /></label>
      <label>산정 근거<textarea value={basis} onChange={e => setBasis(e.target.value)} required /></label>
      <label>메일·일정 출처<textarea value={source} onChange={e => setSource(e.target.value)} required /></label>
      <button type="submit" disabled={saving}>추정값 저장</button>
    </form></details></details>
  </section>
}
