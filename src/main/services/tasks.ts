import { BrowserWindow } from 'electron'
import { randomUUID } from 'crypto'
import type { Task } from '../../shared/types'

export interface TaskHandle {
  id: string
  update(patch: Partial<Task>): void
  progress(value: number, detail?: string): void
  detail(detail: string): void
  done(detail?: string): void
  fail(error: string): void
}

class TaskHub {
  private tasks = new Map<string, Task>()
  private cleanupTimer: NodeJS.Timeout | null = null

  constructor() {
    this.cleanupTimer = setInterval(() => this.prune(), 60_000)
    this.cleanupTimer.unref?.()
  }

  list(): Task[] {
    return [...this.tasks.values()].sort((a, b) => b.createdAt - a.createdAt)
  }

  start(kind: Task['kind'], title: string, detail?: string, instanceId?: string): TaskHandle {
    const id = randomUUID()
    const task: Task = {
      id,
      kind,
      title,
      detail,
      progress: 0,
      indeterminate: true,
      status: 'active',
      createdAt: Date.now(),
      instanceId
    }
    this.tasks.set(id, task)
    this.broadcast(task)
    return {
      id,
      update: (patch) => this.patch(id, patch),
      progress: (value, nextDetail) =>
        this.patch(id, {
          progress: Math.max(0, Math.min(100, value)),
          indeterminate: false,
          ...(nextDetail ? { detail: nextDetail } : {})
        }),
      detail: (nextDetail) => this.patch(id, { detail: nextDetail }),
      done: (nextDetail) =>
        this.patch(id, {
          status: 'done',
          progress: 100,
          indeterminate: false,
          finishedAt: Date.now(),
          ...(nextDetail ? { detail: nextDetail } : {})
        }),
      fail: (error) =>
        this.patch(id, {
          status: 'error',
          error,
          indeterminate: false,
          finishedAt: Date.now()
        })
    }
  }

  patch(id: string, patch: Partial<Task>): void {
    const task = this.tasks.get(id)
    if (!task) return
    Object.assign(task, patch)
    this.broadcast(task)
  }

  dismiss(id: string): void {
    this.tasks.delete(id)
  }

  private prune(): void {
    const now = Date.now()
    for (const [id, task] of this.tasks) {
      if (task.status !== 'active' && task.finishedAt && now - task.finishedAt > 10 * 60_000) {
        this.tasks.delete(id)
      }
    }
  }

  private broadcast(task: Task): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('task:update', task)
    }
  }
}

export const tasks = new TaskHub()
