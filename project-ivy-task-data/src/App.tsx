import './App.css'
import Papa from 'papaparse'
import { useEffect, useMemo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

type CsvRow = {
  task_id: string
  current_pipeline_stage: string
  template_version: string
  block_label: string
  block_type: string
  value_raw: string
  turn: string
  block_index: string
  block_submitted_at: string
}

type BlockEntry = {
  block_type: string
  value_raw: string
  turn?: number
  block_index?: number
  block_submitted_at?: string
}

type TaskData = {
  task_id: string
  current_pipeline_stage?: string
  template_version?: string
  blocks: Map<string, BlockEntry[]>
}

function toNumberOrUndefined(v: string | undefined): number | undefined {
  if (v == null) return undefined
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}

function tryParseJson(valueRaw: string): unknown | undefined {
  const s = valueRaw?.trim()
  if (!s) return undefined
  if (!(s.startsWith('{') || s.startsWith('['))) return undefined
  try {
    return JSON.parse(s)
  } catch {
    return undefined
  }
}

function normalizeValueForDisplay(valueRaw: string): {
  kind: 'json_answer_markdown' | 'markdown' | 'json_pretty' | 'text'
  title?: string
  markdown?: string
  jsonPretty?: string
  text?: string
  instructions?: string
} {
  const parsed = tryParseJson(valueRaw)
  if (
    parsed &&
    typeof parsed === 'object' &&
    !Array.isArray(parsed) &&
    parsed !== null &&
    'answer' in parsed &&
    typeof (parsed as { answer?: unknown }).answer === 'string'
  ) {
    const obj = parsed as { answer: string; instructions?: string }
    return {
      kind: 'json_answer_markdown',
      title: 'answer',
      markdown: obj.answer,
      instructions: typeof obj.instructions === 'string' ? obj.instructions : undefined,
    }
  }

  if (parsed !== undefined) {
    return { kind: 'json_pretty', jsonPretty: JSON.stringify(parsed, null, 2) }
  }

  const s = valueRaw ?? ''
  if (/\n|[#*_`]/.test(s)) return { kind: 'markdown', markdown: s }
  return { kind: 'text', text: s }
}

function parseCsvToTasks(rows: CsvRow[]): TaskData[] {
  const byTask = new Map<string, TaskData>()

  for (const r of rows) {
    const taskId = (r.task_id ?? '').trim()
    if (!taskId) continue

    let task = byTask.get(taskId)
    if (!task) {
      task = {
        task_id: taskId,
        current_pipeline_stage: (r.current_pipeline_stage ?? '').trim() || undefined,
        template_version: (r.template_version ?? '').trim() || undefined,
        blocks: new Map(),
      }
      byTask.set(taskId, task)
    } else {
      task.current_pipeline_stage ||= (r.current_pipeline_stage ?? '').trim() || undefined
      task.template_version ||= (r.template_version ?? '').trim() || undefined
    }

    const label = (r.block_label ?? '').trim() || '(missing block_label)'
    const entries = task.blocks.get(label) ?? []
    entries.push({
      block_type: (r.block_type ?? '').trim(),
      value_raw: r.value_raw ?? '',
      turn: toNumberOrUndefined(r.turn),
      block_index: toNumberOrUndefined(r.block_index),
      block_submitted_at: (r.block_submitted_at ?? '').trim() || undefined,
    })
    task.blocks.set(label, entries)
  }

  const tasks = Array.from(byTask.values())
  tasks.sort((a, b) => a.task_id.localeCompare(b.task_id))

  for (const t of tasks) {
    for (const [label, entries] of t.blocks.entries()) {
      entries.sort((a, b) => {
        const at = a.turn ?? -1
        const bt = b.turn ?? -1
        if (at !== bt) return at - bt
        const ai = a.block_index ?? -1
        const bi = b.block_index ?? -1
        return ai - bi
      })
      t.blocks.set(label, entries)
    }
  }

  return tasks
}

function App() {
  const [tasks, setTasks] = useState<TaskData[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const [expandedLabel, setExpandedLabel] = useState<string | null>(null)

  async function loadFromUrl(url: string) {
    setError(null)
    setTasks(null)
    setSelectedTaskId(null)
    setExpandedLabel(null)

    const res = await fetch(url)
    if (!res.ok) throw new Error(`Failed to load CSV (${res.status})`)
    const csvText = await res.text()
    const parsed = Papa.parse<CsvRow>(csvText, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: false,
    })
    if (parsed.errors?.length) {
      const msg = parsed.errors[0]?.message ?? 'CSV parse error'
      throw new Error(msg)
    }
    const rows = (parsed.data ?? []).filter((r) => r && (r.task_id || r.block_label))
    const built = parseCsvToTasks(rows)
    setTasks(built)
    if (built.length) setSelectedTaskId(built[0].task_id)
  }

  async function loadFromFile(file: File) {
    setError(null)
    setTasks(null)
    setSelectedTaskId(null)
    setExpandedLabel(null)

    const text = await file.text()
    const parsed = Papa.parse<CsvRow>(text, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: false,
    })
    if (parsed.errors?.length) {
      const msg = parsed.errors[0]?.message ?? 'CSV parse error'
      throw new Error(msg)
    }
    const rows = (parsed.data ?? []).filter((r) => r && (r.task_id || r.block_label))
    const built = parseCsvToTasks(rows)
    setTasks(built)
    if (built.length) setSelectedTaskId(built[0].task_id)
  }

  useEffect(() => {
    loadFromUrl('/data.csv').catch((e: unknown) => {
      setError(e instanceof Error ? e.message : String(e))
    })
  }, [])

  const filteredTasks = useMemo(() => {
    if (!tasks) return null
    const q = query.trim().toLowerCase()
    if (!q) return tasks
    return tasks.filter((t) => t.task_id.toLowerCase().includes(q))
  }, [tasks, query])

  const selectedTask = useMemo(() => {
    if (!tasks || !selectedTaskId) return null
    return tasks.find((t) => t.task_id === selectedTaskId) ?? null
  }, [tasks, selectedTaskId])

  const selectedTaskLabels = useMemo(() => {
    if (!selectedTask) return []
    return Array.from(selectedTask.blocks.keys()).sort((a, b) => a.localeCompare(b))
  }, [selectedTask])

  return (
    <div className="appShell">
      <header className="topbar">
        <div className="title">
          <div className="appName">Project Ivy (Offline) Task Data</div>
          <div className="subtitle">Task → Block Labels → Formatted value_raw</div>
        </div>

        <div className="controls">
          <button
            className="btn"
            onClick={() =>
              loadFromUrl('/data.csv').catch((e: unknown) =>
                setError(e instanceof Error ? e.message : String(e)),
              )
            }
          >
            Load bundled CSV
          </button>
          <label className="btn fileBtn">
            Upload CSV
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (!file) return
                loadFromFile(file).catch((err: unknown) =>
                  setError(err instanceof Error ? err.message : String(err)),
                )
                e.currentTarget.value = ''
              }}
            />
          </label>
          <input
            className="search"
            placeholder="Search task_id…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </header>

      <div className="content">
        <aside className="sidebar">
          <div className="sidebarHeader">
            <div className="sidebarTitle">Tasks</div>
            <div className="sidebarMeta">
              {filteredTasks ? `${filteredTasks.length} tasks` : 'Loading…'}
            </div>
          </div>

          {error ? <div className="errorBox">{error}</div> : null}

          <div className="taskList">
            {filteredTasks?.map((t) => {
              const active = t.task_id === selectedTaskId
              return (
                <button
                  key={t.task_id}
                  className={`taskItem ${active ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedTaskId(t.task_id)
                    setExpandedLabel(null)
                  }}
                >
                  <div className="taskId">{t.task_id}</div>
                  <div className="taskMeta">
                    <span className="pill">{t.blocks.size} block_labels</span>
                  </div>
                </button>
              )
            })}
          </div>
        </aside>

        <aside className="labelsPane">
          {!selectedTask ? (
            <div className="emptyPane">
              <div className="emptyTitle">No task selected</div>
              <div className="emptyBody">Click a task_id on the left.</div>
            </div>
          ) : (
            <>
              <div className="paneHeader">
                <div className="paneTitle">Block labels</div>
                <div className="paneSubtitle">{selectedTask.blocks.size}</div>
              </div>
              <div className="labelList">
                {selectedTaskLabels.map((label) => {
                  const active = expandedLabel === label
                  const count = selectedTask.blocks.get(label)?.length ?? 0
                  return (
                    <button
                      key={label}
                      className={`labelRow ${active ? 'active' : ''}`}
                      onClick={() => setExpandedLabel(label)}
                      title={label}
                    >
                      <div className="labelRowLeft">
                        <div className="labelRowLabel">{label}</div>
                        <div className="labelRowMeta">
                          {count} row{count === 1 ? '' : 's'}
                        </div>
                      </div>
                      <div className="chev">›</div>
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </aside>

        <main className="detailPane">
          {!selectedTask ? (
            <div className="emptyPane">
              <div className="emptyTitle">Select a task</div>
              <div className="emptyBody">Then pick a block label.</div>
            </div>
          ) : !expandedLabel ? (
            <div className="emptyPane">
              <div className="emptyTitle">Select a block label</div>
              <div className="emptyBody">It will open here on the right.</div>
            </div>
          ) : (
            <>
              <section className="detailHeader">
                <div className="detailKicker">Task</div>
                <div className="detailTaskId">{selectedTask.task_id}</div>
                <div className="detailKicker" style={{ marginTop: 12 }}>
                  Block label
                </div>
                <div className="detailBlockLabel">{expandedLabel}</div>
              </section>

              <section className="blockPanel">
                <div className="blockPanelHeader">
                  <div className="blockPanelTitle">value_raw</div>
                  <div className="blockPanelCount">
                    {selectedTask.blocks.get(expandedLabel)?.length ?? 0} rows
                  </div>
                </div>

                {(selectedTask.blocks.get(expandedLabel) ?? []).map((entry, idx) => {
                  const norm = normalizeValueForDisplay(entry.value_raw)
                  const subtitleBits = [
                    entry.block_type ? `block_type: ${entry.block_type}` : null,
                    entry.turn != null ? `turn: ${entry.turn}` : null,
                    entry.block_index != null ? `block_index: ${entry.block_index}` : null,
                    entry.block_submitted_at ? `submitted: ${entry.block_submitted_at}` : null,
                  ].filter(Boolean) as string[]

                  return (
                    <article key={idx} className="valueCard">
                      <div className="valueCardTop">
                        <div className="valueCardTitle">row {idx + 1}</div>
                        <div className="valueCardSubtitle">{subtitleBits.join(' • ')}</div>
                      </div>

                      {norm.instructions ? (
                        <div className="callout">
                          <div className="calloutTitle">instructions</div>
                          <div className="calloutBody">{norm.instructions}</div>
                        </div>
                      ) : null}

                      {norm.kind === 'json_answer_markdown' || norm.kind === 'markdown' ? (
                        <div className="markdown">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>
                            {norm.markdown ?? ''}
                          </ReactMarkdown>
                        </div>
                      ) : norm.kind === 'json_pretty' ? (
                        <pre className="pre">{norm.jsonPretty}</pre>
                      ) : (
                        <pre className="pre">{norm.text}</pre>
                      )}
                    </article>
                  )
                })}
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  )
}

export default App
