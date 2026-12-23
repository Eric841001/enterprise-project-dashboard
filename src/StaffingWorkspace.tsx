import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertCircle, ArrowRight, CalendarRange, Check, ChevronLeft, ChevronRight, ClipboardList, Download, Grid2X2, SlidersHorizontal, Table2, Users, X } from 'lucide-react'
import type { Project, Resource } from './types'
import { compareDraft, planningMonths, resourceLoad, reviewProjects, seoulToday, staffingCsv } from './lib/staffing'
import { dailyLoad } from './lib/timeline'
import { evidenceUrl, verificationLabels } from './lib/evidence'
import './staffing.css'
import { EstimatedWorkload } from './EstimatedWorkload'
import { supabase } from './lib/supabase'
import { estimatePercent } from './lib/estimates'

type MatrixEstimate = { resource_id: string; project_id: string; month: string; estimated_hours: number; available_hours: number; basis: string; source_reference: string }

type Period = ReturnType<typeof planningMonths>[number]
const stateLabels: Record<string, string> = { over: '과할당', unknown: '투입률 확인 필요', tentative: '예정 포함', near: '용량 임박', available: '가용' }
const statusLabels: Record<string, string> = { Lead: '리드', Qualified: '검증', Proposal: '제안', Negotiation: '협상', Confirmed: '확정', Planning: '계획', 'In Progress': '진행 중', 'At Risk': '위험', 'On Hold': '보류' }

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const id = useId(), ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const root = ref.current
    root?.querySelector<HTMLButtonElement>('button')?.focus()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const keydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose() }
      if (e.key === 'Tab') {
        const elements = [...(root?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),[tabindex="0"]') ?? [])]
        const first = elements[0], last = elements[elements.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus() }
        if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
      }
    }
    window.addEventListener('keydown', keydown)
    return () => { document.body.style.overflow = overflow; window.removeEventListener('keydown', keydown); previous?.focus() }
  }, [onClose])
  return <div className="staffing-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <section ref={ref} className="staffing-modal" role="dialog" aria-modal="true" aria-labelledby={id}>
      <header><div><span className="staffing-eyebrow">RESOURCE OPERATIONS</span><h2 id={id}>{title}</h2></div><button type="button" className="icon" onClick={onClose} title="닫기" aria-label="닫기"><X /></button></header>
      {children}
    </section>
  </div>
}

export function StaffingWorkspace({ resources, projects, year, month, children }: {
  resources: Resource[]; projects: Project[]; year: number; month: number; children: ReactNode
}) {
  const [params,setParams]=useSearchParams()
  const view=['matrix','people','review'].includes(params.get('view')??'')?params.get('view')!:'matrix'
  const filter=['all','over','free','unknown'].includes(params.get('filter')??'')?params.get('filter')!:'all'
  const sort=['name','load','capacity'].includes(params.get('sort')??'')?params.get('sort')!:'name'
  function update(values:Record<string,string>){setParams(previous=>{const next=new URLSearchParams(previous);for(const [key,value] of Object.entries(values)){if(value==='all'||value==='matrix'||key==='sort'&&value==='name')next.delete(key);else next.set(key,value)}return next},{replace:true})}
  const setView=(value:string)=>update({view:value})
  const setFilter=(value:string)=>update({filter:value})
  const [detail, setDetail] = useState<{ resource: Resource; period: Period } | null>(null)
  const [simulator, setSimulator] = useState<{ resource: Resource; period: Period } | null>(null)
  const [queue, setQueue] = useState<'unassigned' | 'stale' | 'unscheduled' | 'overdue' | 'ended'>('unassigned')
  const periods = planningMonths(year, month)
  const [estimates, setEstimates] = useState<MatrixEstimate[]>([])
  const [estimateError, setEstimateError] = useState(false)
  const [estimateLoading, setEstimateLoading] = useState(Boolean(supabase))
  const [estimateVersion, setEstimateVersion] = useState(0)
  useEffect(() => {
    let active = true
    setEstimates([])
    setEstimateError(false)
    if (!supabase) { setEstimateLoading(false); return () => { active = false } }
    setEstimateLoading(true)
    const end = planningMonths(year, month)[5].key + '-01'
    void supabase.from('workload_estimates').select('resource_id,project_id,month,estimated_hours,available_hours,basis,source_reference')
      .gte('month', `${year}-${String(month).padStart(2, '0')}-01`).lte('month', end)
      .then(result => { if (active) { setEstimateError(!!result.error); setEstimates(result.error ? [] : (result.data ?? []) as MatrixEstimate[]); setEstimateLoading(false) } })
    return () => { active = false }
  }, [year, month, estimateVersion])
  const loads = useMemo(()=>resources.map(resource => {const forecast=planningMonths(year,month).map(period=>{const load=resourceLoad(resource,period.year,period.month,projects),daily=dailyLoad(resource,projects,period.year,period.month);const hasEstimate=estimates.some(e=>e.resource_id===resource.id&&e.month.slice(0,7)===period.key);return {period,load,daily,free:load.unknown||daily.unknown||hasEstimate||estimateError||estimateLoading?null:Math.max(0,load.capacity-daily.peak)}});return {resource,...forecast[0],forecast}}),[resources,projects,year,month,estimates,estimateError,estimateLoading])
  const shown = loads.filter(({ load,daily,free }) => filter === 'all' || (filter === 'free' ? free !== null && free > 0 : filter === 'over' ? daily.peak>load.capacity : load.unknown||daily.unknown)).sort((a,b)=>sort==='load'?b.daily.peak-a.daily.peak||a.resource.name.localeCompare(b.resource.name,'ko'):sort==='capacity'?(b.free??-1)-(a.free??-1)||a.resource.name.localeCompare(b.resource.name,'ko'):a.resource.name.localeCompare(b.resource.name,'ko'))
  const review = reviewProjects(projects)
  const closeDetail = useCallback(() => setDetail(null), [])
  const closeSimulator = useCallback(() => setSimulator(null), [])
  function download() {
    const url = URL.createObjectURL(new Blob([staffingCsv(shown.map(r => r.resource), projects, year, month)], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a'); a.href = url; a.download = `staffing-${periods[0].key}.csv`; a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <div className="staffing-workspace">
    <div className="staffing-summary" aria-label="선택 월 투입 현황">
      <button type="button" aria-label="전체 인력 보기" aria-pressed={filter==='all'&&view==='matrix'} onClick={()=>update({view:'matrix',filter:'all'})}><span>관리 인력</span><strong>{resources.length}<small>명</small></strong><span>{year}년 {month}월</span></button>
      <button type="button" aria-label="과할당 인력 보기" aria-pressed={filter==='over'&&view==='matrix'} data-tone="over" onClick={()=>update({view:'matrix',filter:'over'})}><span>과할당</span><strong>{loads.filter(r => r.daily.peak>r.load.capacity).length}<small>명</small></strong><span>날짜가 겹치는 용량 초과</span></button>
      <button type="button" aria-label="여유 인력 보기" aria-pressed={filter==='free'&&view==='matrix'} data-tone="available" onClick={()=>update({view:'matrix',filter:'free'})}><span>배정 기준 여유</span><strong>{estimateLoading || estimateError ? '—' : loads.filter(r => r.free !== null && r.free > 0).length}<small>명</small></strong><span>{estimateLoading ? '추정 업무 불러오는 중' : estimateError ? '추정 업무 조회 필요' : '미확인·추정 업무 제외'}</span></button>
      <button type="button" aria-label="투입률 확인 필요 인력 보기" aria-pressed={filter==='unknown'&&view==='matrix'} data-tone="unknown" onClick={()=>update({view:'matrix',filter:'unknown'})}><span>투입률 확인 필요</span><strong>{loads.filter(r => r.load.unknown).length}<small>명</small></strong><span>업무는 등록됨 · 투입률 미확인</span></button>
    </div>
    <div className="staffing-viewbar">
      <div role="tablist" aria-label="리소스 보기">
        {[['matrix', '월별 투입률', Table2], ['people', '인력별 보기', Users], ['review', '운영 점검', ClipboardList]].map(([key, label, Icon]) => {
          const I = Icon as typeof Table2
          return <button key={key as string} id={`staffing-tab-${key}`} role="tab" tabIndex={view === key ? 0 : -1} aria-selected={view === key} aria-controls="staffing-view" onClick={() => setView(key as string)} onKeyDown={e => {
            if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return
            e.preventDefault()
            const tabs = [...(e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])]
            const index = tabs.indexOf(e.currentTarget)
            const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (index + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
            tabs[next]?.click(); tabs[next]?.focus()
          }}><I />{label as string}</button>
        })}
      </div>
      {view !== 'people' && <div className="staffing-actions">
        <button type="button" className="secondary" disabled={!resources.length} onClick={() => setSimulator({ resource: resources[0], period: periods[0] })}><SlidersHorizontal /> 배정 검토</button>
        {view === 'matrix' && <button type="button" className="icon" disabled={!shown.length} onClick={download} aria-label="월별 투입률 CSV 다운로드" title="CSV 다운로드"><Download /></button>}
      </div>}
    </div>
    <div id="staffing-view" role="tabpanel" aria-labelledby={`staffing-tab-${view}`}>
      {view === 'people' ? children : view === 'matrix' ? <>
        <div className="staffing-section-head"><div><h2>6개월 배정 현황</h2><span>{periods[0].label} — {periods[5].label}</span></div>
          <div className="staffing-controls"><label className="staffing-filter">배정 상태 <select aria-label="배정 상태 필터" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">전체 인력</option><option value="over">과할당</option><option value="free">여유 있음</option><option value="unknown">투입률 확인 필요</option></select></label><label className="staffing-filter">정렬 <select aria-label="인력 정렬" value={sort} onChange={e=>update({sort:e.target.value})}><option value="name">이름순</option><option value="load">최대 투입률 높은 순</option><option value="capacity">확인 가능한 여유순</option></select></label><span className="result-count">{shown.length}명 / {resources.length}명</span></div>
        </div>
        <div className="staffing-legend"><span><i className="firm" />등록 배정률</span><span><i className="tentative" />예정 포함</span><span><i className="over" />용량 초과</span><span><i className="unknown" />투입률 확인 필요</span><span className="staffing-legend-hint">셀을 선택하면 업무별 기간과 근거를 볼 수 있습니다</span></div>
        {estimateError && <p role="alert">추정 투입률을 불러오지 못했습니다. 데이터를 새로고침해 주세요.</p>}
        <div className="staffing-table-scroll">
          <table className="staffing-matrix"><caption className="sr-only">인력별 6개월 투입률. 월별 상세에서 프로젝트별 배정 근거 확인.</caption>
            <thead><tr><th scope="col">인력 / 주요 기술</th>{periods.map(p => <th key={p.key} scope="col" aria-current={p.key === seoulToday().slice(0, 7) ? 'date' : undefined}>{p.label}</th>)}<th scope="col">다음 여유</th></tr></thead>
            <tbody>{shown.map(({ resource,forecast }) => {
              const free = forecast.find(p => p.free !== null && p.free > 0)?.period
              return <tr key={resource.id}>
                <th scope="row"><button className="staffing-person" onClick={() => setDetail({ resource, period: periods[0] })}><span className="avatar">{resource.name.slice(0, 2)}</span><span><strong>{resource.name}</strong><small>{resource.skill}</small></span></button></th>
                {forecast.map(({period,load:l,daily:d}) => {
                  const matching = estimates.filter(e => e.resource_id === resource.id && e.month.slice(0, 7) === period.key)
                  const empty = !l.lines.length && !matching.length
                  const tone=empty?'empty':d.peak>l.capacity?'over':l.unknown||d.unknown||(!l.lines.length && matching.length>0)?'unknown':l.tentative>0?'tentative':d.peak>=l.capacity*.8&&d.peak>0?'near':'available'
                  const denominators = new Set(matching.map(e => Number(e.available_hours)))
                  const estimate = matching.length && denominators.size === 1 ? estimatePercent(matching.reduce((sum, e) => sum + Number(e.estimated_hours), 0), Number(matching[0].available_hours)) : null
                  const status = l.unknown ? d.peak === 0 ? '업무 등록 · 투입률 확인 필요' : '일부 업무의 투입률 확인 필요' : !l.lines.length && matching.length ? '추정 업무 있음 · 확정 배정 없음' : ''
                  return <td key={period.key}><button className={`staffing-cell ${tone}`} onClick={() => setDetail({ resource, period })} title={`날짜별 최대 ${d.peak}% · 등록 합계 ${l.total}% · 새 근거 확인 ${l.confirmed}% · 예정 ${l.tentative}% · 기존 등록 ${l.legacy}%${l.unknown ? ' · 투입률 확인 필요' : ''}`} aria-label={`${resource.name} ${period.year}년 ${period.month}월 투입 상세${status ? ` · ${status}` : ''}${matching.length ? estimate === null ? ' · 추정 기준 확인 필요' : ` · 추정 ${estimate}% ${matching.length}건` : ''}`}>
                    {empty ? <><strong className="staffing-empty-mark">—</strong><small>배정 없음</small></> : <>
                      <span className="staffing-cell-kicker">{d.peak > 0 ? '등록 배정률' : estimate !== null ? '부분 추정' : '배정률'}</span>
                      <strong>{d.peak > 0 ? `${d.peak}%` : estimate !== null ? `${estimate}%` : '확인 필요'}{l.unknown && d.peak > 0 && <AlertCircle aria-hidden="true" />}</strong>
                      <span className="staffing-cell-meta">{l.lines.length ? `${l.lines.length}개 업무` : `${matching.length}개 추정 업무`}{l.unknown ? ' · 비율 미확인' : l.tentative ? ' · 예정 포함' : ''}</span>
                      {matching.length > 0 && d.peak > 0 && <span className="staffing-estimate">{estimate === null ? '추정 기준 확인 필요' : `부분 추정 ${estimate}%`}</span>}
                      {matching.length > 0 && d.peak === 0 && estimate === null && <span className="staffing-estimate">추정 기준 확인 필요</span>}
                    </>}
                  </button></td>
                })}
                <td><span className="staffing-next">{free ? free.label : forecast.some(p => p.free === null) ? '확인 필요' : '기간 내 없음'}</span></td>
              </tr>
            })}</tbody>
          </table>
          {!shown.length && <div className="staffing-empty"><Grid2X2 /><p>조건에 맞는 인력이 없습니다.</p>{filter !== 'all' && <button className="secondary" onClick={() => setFilter('all')}>필터 초기화</button>}</div>}
        </div>
        <p className="staffing-method-note">등록 배정률은 월중 날짜별 최대값입니다. 부분 추정은 확인된 일부 업무만 반영하며, 등록 배정과 중복될 수 있습니다. 미확인 또는 추정 업무가 있는 달은 여유를 확정하지 않습니다.</p>
      </> : <>
        <div className="staffing-section-head"><div><h2>운영 점검</h2><span>{seoulToday()} 기준</span></div></div>
        <div className="staffing-queue-tabs">{([['unassigned','인력 미배정'],['stale','7일 이상 미갱신'],['unscheduled','기간 확인 필요'],['overdue','후속조치 기한 초과'],['ended','종료일 경과']] as const).map(([key,label]) => <button aria-pressed={queue === key} key={key} onClick={() => setQueue(key)}>{label}<b>{review[key].length}</b></button>)}</div>
        <div className="staffing-queue">{review[queue].map(p => <Link key={p.id} to={`/projects/${p.id}`}><span><strong>{p.customer}</strong><span>{p.name}</span><small>{statusLabels[p.status] ?? p.status} · {p.manager} · 최근 변경 {p.updatedAt}</small></span><ArrowRight /></Link>)}{!review[queue].length && <div className="staffing-empty"><Check /><p>해당하는 프로젝트가 없습니다.</p></div>}</div>
      </>}
    </div>
    <EstimatedWorkload resources={resources} projects={projects} year={year} month={month} onSaved={() => setEstimateVersion(v => v + 1)} />
    {detail && <ResourceDetail resource={detail.resource} initialPeriod={detail.period} projects={projects} onClose={closeDetail} onSimulate={period => { setSimulator({ resource: detail.resource, period }); setDetail(null) }} />}
    {simulator && <AllocationSimulation resources={resources} initial={simulator.resource} year={simulator.period.year} month={simulator.period.month} projects={projects} onClose={closeSimulator} />}
  </div>
}

function ResourceDetail({ resource, initialPeriod, projects, onClose, onSimulate }: {
  resource: Resource; initialPeriod: Period; projects: Project[]; onClose: () => void; onSimulate: (period: Period) => void
}) {
  const [period, setPeriod] = useState(initialPeriod)
  const [estimatedLines, setEstimatedLines] = useState<MatrixEstimate[]>([])
  const [estimatedError, setEstimatedError] = useState(false)
  useEffect(() => {
    let active = true
    setEstimatedLines([]); setEstimatedError(false)
    if (!supabase) return () => { active = false }
    void supabase.from('workload_estimates').select('resource_id,project_id,month,estimated_hours,available_hours,basis,source_reference')
      .eq('resource_id', resource.id).eq('month', `${period.key}-01`)
      .then(result => { if (active) { setEstimatedError(!!result.error); setEstimatedLines(result.error ? [] : (result.data ?? []) as MatrixEstimate[]) } })
    return () => { active = false }
  }, [resource.id, period.key])
  const load = resourceLoad(resource, period.year, period.month, projects)
  const timeline = dailyLoad(resource, projects, period.year, period.month)
  const detailTone = timeline.peak>load.capacity?'over':load.unknown||timeline.unknown?'unknown':load.tentative>0?'tentative':timeline.peak>=load.capacity*.8&&timeline.peak>0?'near':'available'
  const history = projects.filter(p => p.resources.includes(resource.name) || p.manager === resource.name)
  function move(amount: number) { setPeriod(planningMonths(period.year, period.month + amount, 1)[0]) }
  return <Modal title={`${resource.name} · 배정 상세`} onClose={onClose}>
    <div className="staffing-modal-body">
      <div className="staffing-detail-top"><p>{resource.role}<br /><strong>{resource.skill}</strong></p><div className="staffing-month-switch"><button className="icon" title="이전 달" aria-label="이전 달" onClick={() => move(-1)}><ChevronLeft /></button><strong>{period.label}</strong><button className="icon" title="다음 달" aria-label="다음 달" onClick={() => move(1)}><ChevronRight /></button></div></div>
      <div className={`staffing-load ${detailTone}`}><div><span>등록 투입률 합계</span><strong>{load.total}%</strong></div><span>{load.total>timeline.peak&&detailTone!=='over'?'기간 분산 배정':stateLabels[detailTone]}</span><small>새 근거 확인 {load.confirmed}% · 예정 {load.tentative}% · 기존 등록 유지 {load.legacy}% · 미확인 {load.unverified}% · 기준 용량 {load.capacity}%</small></div>
      {load.unknown && <p className="staffing-caution"><AlertCircle />업무 또는 담당 기간은 등록됐지만 투입률이 확인되지 않은 항목이 있습니다. 실제 수행 여부와 시간은 업무별 근거에서 확인해 주세요.</p>}
      <section className="staffing-daily" aria-label="날짜별 겹침 확인"><h3>날짜별 투입 확인</h3>
        <p>월중 최대 <strong>{timeline.peak}%</strong> · 달력일 평균 <strong>{timeline.average}%</strong> · 용량 초과 <strong>{timeline.conflicts.length}일</strong></p>
        <small>등록된 기간의 날짜별 합산입니다. 실근무시간·휴가·공휴일을 반영한 가동률은 아닙니다.{timeline.unknown && ' 미확인 배정이 있어 가용량은 추가 확인이 필요합니다.'}</small>
        <div className="staffing-days">{timeline.rows.map(d => <span key={d.date} className={d.over?'over':d.unknown?'unknown':''} title={`${d.date} · ${d.total}% · ${[...new Set(d.lines.map(l=>l.project.customer))].join(', ')}`}><small>{d.date.slice(8)}</small><strong>{d.total}%</strong></span>)}</div>
        {timeline.conflicts.length > 0 && <details><summary>겹치는 날짜와 프로젝트 보기</summary>{timeline.conflicts.map(d => <p key={d.date}>{d.date} · {d.total}% · {[...new Set(d.lines.map(l=>`${l.project.customer} ${l.project.name}`))].join(' / ')}</p>)}</details>}
      </section>
      <h3>이달 배정 근거</h3>
      <div className="staffing-detail-lines">{load.lines.map(line => <div key={line.project.id}>
        <div><Link to={`/projects/${line.project.id}`} onClick={onClose}><strong>{line.project.customer} · {line.project.name}</strong><ArrowRight /></Link><small>{statusLabels[line.project.status] ?? line.project.status} · {line.managerOnly ? 'PM 지정만 있음' : '배정 기록'}</small>
          {line.dates.map((d, i) => <time key={i}>{d.startDate} - {d.endDate}</time>)}
          {line.project.resourceAssignments?.[resource.name]?.filter(a => a.startDate.slice(0,7)<=period.key && a.endDate.slice(0,7)>=period.key).map((a,i) => <small key={`basis-${a.id ?? i}`}>
            {a.verification ? verificationLabels[a.verification] : '기존 등록값 · 근거 상태 미분류'} · {a.kind === 'included' ? '기본 배정 포함 활동' : '별도 투입'}
            {evidenceUrl(a.basis) && <a href={evidenceUrl(a.basis)} target="_blank" rel="noreferrer"> 확인 근거</a>}
          </small>)}
          {!line.dates.length && <time>{line.project.startDate ?? '시작일 미정'} - {line.project.endDate ?? '종료일 미정'}</time>}
        </div><strong className={line.unknown ? 'staffing-unknown-text' : ''}>{line.unknown && line.allocation === 0 ? '투입률 확인 필요' : `${line.allocation}%`}{line.unknown && line.allocation !== 0 && <small>일부 투입률 확인 필요</small>}</strong>
      </div>)}{!load.lines.length && <p className="muted">이달 배정된 프로젝트가 없습니다.</p>}</div>
      <h3>이달 추정 업무</h3>
      {estimatedError && <p role="alert">추정 업무를 불러오지 못했습니다.</p>}
      <div className="staffing-detail-lines">{estimatedLines.map(line => {
        const project = projects.find(p => p.id === line.project_id)
        return <div key={line.project_id}><div>
          {project ? <Link to={`/projects/${project.id}`} onClick={onClose}><strong>{project.customer} · {project.name}</strong><ArrowRight /></Link> : <strong>업무 정보 확인 필요</strong>}
          <small>추정 {line.estimated_hours}시간 / 기준 {line.available_hours}시간</small><small>{line.basis}</small><small>출처: {line.source_reference}</small>
        </div><strong>추정 {estimatePercent(Number(line.estimated_hours), Number(line.available_hours))}%</strong></div>
      })}{!estimatedError && !estimatedLines.length && <p className="muted">이달 등록된 추정 업무가 없습니다.</p>}</div>
      <details className="staffing-history"><summary>프로젝트 이력 <b>{history.length}</b></summary>{history.map(p => <Link key={p.id} to={`/projects/${p.id}`} onClick={onClose}><span>{p.customer} · {p.name}</span><small>{statusLabels[p.status] ?? p.status}</small></Link>)}</details>
    </div>
    <footer><span>배정 기록 기준 · 휴가 미반영</span><button className="primary" onClick={() => onSimulate(period)}><SlidersHorizontal />추가 배정 검토</button></footer>
  </Modal>
}

function AllocationSimulation({ resources, initial, year, month, projects, onClose }: {
  resources: Resource[]; initial: Resource; year: number; month: number; projects: Project[]; onClose: () => void
}) {
  const first = planningMonths(year, month, 1)[0]
  const [resourceId, setResourceId] = useState(initial.id)
  const [allocation, setAllocation] = useState(25)
  const [start, setStart] = useState(`${first.key}-01`)
  const [end, setEnd] = useState(`${first.key}-${new Date(Date.UTC(year, month, 0)).getUTCDate()}`)
  const resource = resources.find(r => r.id === resourceId) ?? initial
  const rows = compareDraft(resource, projects, start, end, allocation)
  const overloaded = rows.filter(r => r.over)
  return <Modal title="추가 배정 검토" onClose={onClose}>
    <div className="staffing-modal-body">
      <div className="staffing-simulation-fields">
        <label>인력<select value={resourceId} onChange={e => setResourceId(e.target.value)}>{resources.map(r => <option key={r.id} value={r.id}>{r.name} · {r.skill}</option>)}</select></label>
        <label>시작일<input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
        <label>종료일<input type="date" value={end} onChange={e => setEnd(e.target.value)} /></label>
      </div>
      <div className="staffing-slider"><label htmlFor="draft-allocation">추가 투입률</label><strong>{allocation}%</strong><input id="draft-allocation" aria-label="추가 투입률" type="range" min="0" max="100" step="5" value={allocation} onChange={e => setAllocation(Number(e.target.value))} /></div>
      {!rows.length ? <p role="alert" className="form-error">시작일·종료일을 확인해 주세요. 검토 기간은 최대 24개월입니다.</p> : <>
        <div className={`staffing-simulation-result ${overloaded.length ? 'over' : 'available'}`} role="status">{overloaded.length ? <AlertCircle /> : <Check />}<span>{overloaded.length ? `${overloaded.length}개월 용량 초과` : '등록 용량 이내'}<small>{rows.some(r => r.before.unknown) ? '미입력 배정 포함: 실제 가용량 확인 필요' : '기존 배정 + 추가 투입률'}</small></span></div>
        <div className="staffing-simulation-table"><table><caption className="sr-only">추가 배정 전후 비교</caption><thead><tr><th>기간</th><th>기존 최대</th><th>추가 후 최대</th><th>최소 잔여 용량</th></tr></thead><tbody>{rows.map(r => <tr key={r.key}><th>{r.label}</th><td>{r.before.total}%{r.before.unknown && ' + 미입력'}</td><td className={r.over ? 'staffing-over-text' : ''}>{r.after}%</td><td>{r.before.unknown ? '확인 필요' : `${r.before.capacity - r.after}%`}</td></tr>)}</tbody></table></div>
      </>}
    </div>
    <footer><span><CalendarRange />검토 전용 · 기존 배정 변경 없음</span><button className="secondary" onClick={onClose}>검토 닫기</button></footer>
  </Modal>
}
