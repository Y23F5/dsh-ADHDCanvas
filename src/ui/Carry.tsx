import type { Host, SessionId } from '../dsh/contract.ts'
import { prepareSuggestion, type Suggestion } from '../core/suggest.ts'
import { suggest } from '../dsh/suggest.ts'
import { createContext, useEffect, useRef, useContext, useState } from 'react'
import { EvidenceDetails, ToolResult } from './ToolResult.tsx'
import { Excerpt } from './Excerpt.tsx'
import { ReadingRow } from './ReadingRow.tsx'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { callsOf, subject } from '../core/activity.ts'
import { destinations, type Destination, type Extract } from '../core/extracts.ts'
import { pathTo, type Card } from '../core/graph.ts'
import { locator, type Anchor, type Mark } from '../core/quote.ts'
import type { Note } from '../dsh/data.ts'
import type { Review } from '../dsh/reviews.ts'

export type Picked = Destination & Pick<Extract,'version'|'markdown'>
export const CarryContext = createContext<{
  capture: (picked:Picked) => void
  available: (id:string) => boolean
} | undefined>(undefined)

export function CarryAction({turn,anchor,version,consume,format}: {
  turn:string;anchor:Anchor;version?:Picked['version'];consume:()=>boolean;format?:(anchor:Anchor)=>string|undefined
}) {
  const context = useContext(CarryContext)
  if (!context?.available(turn)) return null
  return <button type="button" className="ac-selection" onPointerDown={e=>e.preventDefault()}
    onClick={() => { if (consume()) context.capture({turn,anchor:locator(anchor),markdown:format?.(anchor),version:version ?? 'original'}) }}>
    带回原文
  </button>
}

type Options = {
  host:Host
  picked: Picked
  cards: Map<string,Card>
  captions: Map<string,string>
  notes: Note[]
  marks: Record<string,Mark[]>
  reviews: Record<string, Review>
  root?:string
  close:()=>void
  save:(item:Extract)=>void
}
function choices({cards,picked,notes,marks,root,captions,reviews}:Options) {
  const path = pathTo(cards, picked.turn)
  const start = path.findIndex(c => c.turn.id === root)
  const turns = start >= 0 ? path.slice(start) : path
  const targets = destinations(cards,picked.turn,notes,marks,root).map((dest,index) =>
    ({dest,id:'q'+(index+1),number:cards.get(dest.turn)!.turn.number}))
  const tools = turns.flatMap(({turn},i) => [...callsOf(turn.activity)].filter(call=>call.status==='done' && call.output?.trim())
    .map((call,j)=>({call,turn,id:'r'+(i+1)+'t'+(j+1)})))
  const review = picked.version === 'revised' ? reviews[picked.turn] : undefined
  const source = cards.get(picked.turn)?.turn
  const prepared = prepareSuggestion({
    excerpt:picked.markdown ?? picked.anchor.text,
    path:turns.map(({turn},i)=>({id:'r'+(i+1),question:captions.get(turn.id) ?? '',
      answer:turn.id === picked.turn && !review ? turn.answer : reviews[turn.id]?.revised ?? turn.answer})),
    targets:targets.map(({dest,id})=>({id,text:dest.anchor.text})),
    tools:tools.map(({id,call})=>({id,name:call.name,input:call.input,output:call.output!})),
  })
  const origin = { sourceEnd:source?.endSeq, reviewId:review?.ref?.id, model:review?.report?.model || source?.model }
  return {targets,tools,prepared,origin,question:captions.get(picked.turn) ?? ''}
}

export function Carry(props:Options) {
  const {picked,close,save,cards} = props
  const [{ targets,tools,question,prepared,origin }] = useState(() => choices(props))
  const [chosen, choose] = useState<string[]>(targets[0] ? [targets[0].id] : [])
  const [checked, check] = useState<string[]>([])
  const turn = cards.get(picked.turn)?.turn
  const job = useRef<AbortController | undefined>(undefined)
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const [advice, recommend] = useState<Suggestion>()
  const [applied, apply] = useState(false)
  useEffect(()=>() => job.current?.abort(),[])
  function stop() { job.current?.abort(); job.current = undefined; wait(false) }
  async function request() {
    if (!turn || job.current) return
    const task = new AbortController()
    job.current = task
    wait(true)
    report('')
    try {
      const result = await suggest(props.host,turn.session as SessionId,prepared,task.signal)
      if (!task.signal.aborted) recommend(result)
    } catch(e) {
      if (!task.signal.aborted) report(e instanceof Error ? e.message : String(e))
    } finally {
      if (job.current === task) stop()
    }
  }
  function useRecommendation() {
    if (!advice) return
    if (advice.targets.length) choose(advice.targets)
    check(prev => [...new Set([...prev,...advice.evidence.map(e=>e.id)])])
    apply(true)
  }
  const toggle = (list:string[],key:string) => list.includes(key) ? list.filter(k=>k!==key) : [...list,key]
  function submit() {
    const selected = targets.filter(t => chosen.includes(t.id)).map(t => t.dest)
    if (!turn || !selected.length) return
    save({
      id:crypto.randomUUID(), question, source:{turn:picked.turn,anchor:picked.anchor}, version:picked.version, markdown:picked.markdown,
      ...origin, targets:selected, evidence:tools.filter(t=>checked.includes(t.id)).flatMap(t => {
        const link = {turn:t.turn.id,call:t.call.id,name:t.call.name}
        const clips = advice?.evidence.filter(e=>e.id===t.id) ?? []
        return applied && clips.length ? clips.map(e=>({...link,excerpt:e.excerpt})) : [link]
      }),
    })
  }
  return <Modal open title="带回原文" closeLabel="关闭" onClose={close} footer={<>
    <Button onClick={close}>取消</Button>
    <Button variant="primary" disabled={!turn || !chosen.length} onClick={submit}>
      {chosen.length ? '带回 ' + chosen.length + ' 处' : '选择原句'}
    </Button>
  </>}>
    <div className="ac-carry">
      <div className="ac-carry-selection"><Excerpt markdown={picked.markdown} text={picked.anchor.text} /></div>
      {!!targets.length && <div className="ac-suggest">
        {!advice && <>
          <Button size="sm" disabled={!turn} onClick={busy ? stop : request}>{busy ? '停止查找' : '帮我找依据'}</Button>
          <small>当前 DSH 模型 · 1 次请求</small>
          <details><summary>查看将发送的 {prepared.path.length} 轮问答、{prepared.targets.length} 处选文和 {prepared.tools.length} 条工具记录
            {prepared.truncated && '（有截取）'}</summary>
            <small>材料约 {prepared.prompt.length} 字符 · 输出上限 2048 tokens</small>
            <pre>{JSON.stringify(JSON.parse(prepared.prompt),null,2)}</pre>
          </details>
          {busy && <p role="status">正在回看对话和工具返回…</p>}
          {error && <p role="alert">{error}</p>}
        </>}
        {advice && <div role="status">
          <strong>模型建议</strong>
          <p>{advice.reason}</p>
          {advice.evidence.map(e => <blockquote key={e.id+e.excerpt}>
            <small>{tools.find(t=>t.id===e.id)?.call.name}</small>{e.excerpt}
          </blockquote>)}
          {(!!advice.targets.length || !!advice.evidence.length) &&
            <Button size="sm" disabled={applied} onClick={useRecommendation}>{applied ? '已采用 · 可调整' : '采用建议'}</Button>}
        </div>}
      </div>}
      <h4>放在哪些原句旁？</h4>
      {!targets.length && <p>上文还没有选句。在来源回答划线后可以放回这里。</p>}
      {targets.map(({id,dest,number}) => <label key={id}>
        <input type="checkbox" checked={chosen.includes(id)} onChange={()=>choose(toggle(chosen,id))}/>
        <span><small>第 {number} 轮</small>{dest.anchor.text}{advice?.targets.includes(id) && <small> · 推荐</small>}</span>
      </label>)}
      {!!tools.length && <details key={applied?'chosen':'tools'} open={applied && checked.length>0}><summary>关联工具记录 · 已选 {checked.length} / {tools.length}</summary>
        {tools.map(({id,call,turn}) => <section key={id}>
          <label><input type="checkbox" checked={checked.includes(id)} onChange={()=>check(toggle(checked,id))}/>
            <span><small>第 {turn.number} 轮</small>{call.name} · {subject(call.input)}{advice?.evidence.some(e=>e.id===id) && <small> · 推荐</small>}</span>
          </label>
          <details><summary>查看返回</summary><ToolResult call={call} /></details>
        </section>)}
      </details>}
    </div>
  </Modal>
}

export function Returned({item,cards,open,locate,detach,revised,expanded}: {
  expanded?:boolean;item:Extract;cards:Map<string,Card>;open:(id:string,anchor?:Anchor,version?:Extract['version'])=>void
  locate:(id:string)=>void;detach:()=>void;revised:Record<string, Review>
}) {
  const [confirm,ask] = useState(false)
  const source = cards.get(item.source.turn)
  const original = item.version === 'original'
  const review = revised[item.source.turn]
  const changed = (item.sourceEnd !== undefined && item.sourceEnd !== source?.turn.endSeq) ||
    (item.reviewId !== undefined && item.reviewId !== review?.ref?.id)
  const current = !changed && source && (original ? source.turn.answer : review?.revised)
  const model = item.model || (current && (original ? source?.turn.model : review?.report?.model))
  return <ReadingRow badge="带回" expanded={expanded} title={item.question || item.source.anchor.text}
    hint={source ? '第 ' + source.turn.number + ' 轮' : '来源暂不可用'}
    locate={source ? () => locate(item.source.turn) : undefined}>
    <div className="ac-returned">
      <Excerpt markdown={item.markdown} text={item.source.anchor.text} />
      {source && !current && <small>这里保留了带回时的摘录</small>}
      <div className="ac-return-meta">
        <button className="ac-origin" disabled={!current} title={item.question}
          onClick={()=>open(item.source.turn,item.source.anchor,item.version)}>
          {current && source ? '第 ' + source.turn.number + ' 轮 ↗' : '来源版本暂不可用'}
        </button>
        <small>{original ? '原回答' : '核实修订版'}{model && ' · ' + model}</small>
        {confirm ? <><button className="ac-origin" onClick={detach}>确认移除</button>
          <button className="ac-origin" onClick={()=>ask(false)}>保留</button></>
          : <button className="ac-origin" onClick={()=>ask(true)}>移除此处</button>}
        {item.evidence.map(ev=>{
          const turn = cards.get(ev.turn)?.turn
          const call = turn && [...callsOf(turn.activity)].find(c=>c.id===ev.call && c.name===ev.name)
          return <EvidenceDetails key={ev.turn + ':' + ev.call + ':' + ev.excerpt}
            name={ev.name} call={call} excerpt={ev.excerpt} />
        })}
      </div>
    </div>
  </ReadingRow>
}
