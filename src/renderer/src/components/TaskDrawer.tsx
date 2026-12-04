import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  CircleStop,
  DownloadCloud,
  Package,
  Play,
  Square,
  Terminal,
  X
} from 'lucide-react'
import { useStore } from '../store'
import LoadingIcon from './LoadingIcon'

type Tab = 'tasks' | 'console'

export default function TaskDrawer(): React.JSX.Element | null {
  const open = useStore((state) => state.ui.downloadsOpen)
  const setOpen = useStore((state) => state.setDownloadsOpen)
  const tasks = useStore((state) => state.tasks)
  const dismissTask = useStore((state) => state.dismissTask)
  const logs = useStore((state) => state.logs)
  const launch = useStore((state) => state.launch)
  const stopGame = useStore((state) => state.stopGame)
  const [tab, setTab] = useState<Tab>('tasks')
  const logRef = useRef<HTMLDivElement>(null)

  const active = tasks.filter((task) => task.status === 'active')
  const recent = tasks.filter((task) => task.status !== 'active')
  const running = launch.status === 'running' || launch.status === 'downloading' || launch.status === 'preparing'

  useEffect(() => {
    if (tab === 'console' && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight
    }
  }, [logs, tab, open])

  useEffect(() => {
    if (open && running) setTab((current) => (current === 'console' ? current : current))
  }, [open, running])

  if (!open) return null

  return (
    <>
      <div className="drawer-backdrop" onMouseDown={() => setOpen(false)} />
      <aside className="drawer" aria-label="Downloads and console">
        <div className="drawer-head">
          <div>
            <h3>Activity</h3>
            <p>
              {active.length > 0
                ? `${active.length} task${active.length === 1 ? '' : 's'} in progress`
                : 'Downloads, installs and game logs'}
            </p>
          </div>
          <button className="modal-close" onClick={() => setOpen(false)} aria-label="Close drawer">
            <X />
          </button>
        </div>
        <div className="drawer-tabs">
          <button className={`tab ${tab === 'tasks' ? 'active' : ''}`} onClick={() => setTab('tasks')}>
            Queue
            <span className="tab-count">{tasks.length}</span>
          </button>
          <button className={`tab ${tab === 'console' ? 'active' : ''}`} onClick={() => setTab('console')}>
            Console
            <span className="tab-count">{logs.length > 999 ? '999+' : logs.length}</span>
          </button>
        </div>

        <div className="drawer-body" ref={logRef}>
          {tab === 'tasks' && (
            <>
              {running && (
                <div
                  className="notice"
                  style={{ marginBottom: 12, alignItems: 'center' }}
                >
                  <Play size={15} />
                  <span style={{ flex: 1 }}>
                    <strong>Minecraft is {launch.status === 'running' ? 'running' : 'starting'}.</strong>{' '}
                    {launch.message && launch.status !== 'running' ? launch.message : 'Press Stop to close it.'}
                  </span>
                  <button className="btn btn-sm btn-danger" onClick={() => stopGame()}>
                    <Square /> Stop
                  </button>
                </div>
              )}
              {tasks.length === 0 && (
                <div className="console-empty">
                  Nothing downloading right now.
                  <br />
                  Installs and game files will show up here.
                </div>
              )}
              {[...active, ...recent].map((task) => (
                <div key={task.id} className="task-item">
                  <div
                    className={`task-icon ${task.status === 'active' ? 'active' : task.status === 'done' ? 'done' : task.status === 'error' ? 'error' : ''}`}
                  >
                    {task.status === 'active' && <LoadingIcon />}
                    {task.status === 'done' && <CheckCircle2 />}
                    {task.status === 'error' && <AlertCircle />}
                    {task.status === 'cancelled' && <CircleStop />}
                  </div>
                  <div className="task-main">
                    <div className="task-title-row">
                      <span className="task-title">{task.title}</span>
                      {task.status === 'active' && !task.indeterminate && (
                        <span className="task-pct">{Math.round(task.progress)}%</span>
                      )}
                    </div>
                    <div className="task-detail">{task.error ?? task.detail ?? task.kind}</div>
                    {task.status === 'active' && (
                      <div className="task-bar">
                        <div className={`progress ${task.kind === 'launch' ? 'is-green' : ''}`}>
                          <span
                            style={{
                              width: `${task.indeterminate ? 35 : Math.max(3, task.progress)}%`,
                              ...(task.indeterminate
                                ? { animation: 'pulseSoft 1.2s ease infinite' }
                                : {})
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                  {task.status !== 'active' && (
                    <button
                      className="task-dismiss"
                      onClick={() => dismissTask(task.id)}
                      aria-label="Dismiss task"
                    >
                      <X />
                    </button>
                  )}
                </div>
              ))}
            </>
          )}

          {tab === 'console' && (
            <>
              {logs.length === 0 ? (
                <div className="console-empty">
                  <Terminal size={22} style={{ opacity: 0.4, marginBottom: 8 }} />
                  <br />
                  Launch an instance to see Minecraft output here.
                </div>
              ) : (
                <div className="console">
                  {logs.map((line) => (
                    <div key={line.id} className={`console-line ${line.stream}`}>
                      <span className="t">
                        {new Date(line.time).toLocaleTimeString([], {
                          hour12: false,
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit'
                        })}
                      </span>
                      <span>{line.text}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </>
  )
}
