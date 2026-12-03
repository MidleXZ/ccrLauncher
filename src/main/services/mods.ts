import { randomUUID } from 'crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'fs'
import { basename, extname, join } from 'path'
import type {
  BundleInstallResult,
  Instance,
  InstalledMod,
  InstallResult,
  ModFile,
  ModSource
} from '../../shared/types'
import type { ConfigStore } from '../config'
import { CurseforgeService } from './curseforge'
import { downloadToFile, sanitizeFileName } from './http'
import { ModrinthService } from './modrinth'
import { tasks, type TaskHandle } from './tasks'

interface InstallPlanItem {
  source: 'modrinth' | 'curseforge'
  projectId: string
  versionId: string
  name: string
  iconUrl?: string
  projectUrl?: string
  versionNumber: string
  fileName: string
  size: number
  url: string
}

const META_FILE = '.ccr-mods.json'

export class ModsService {
  constructor(
    private config: ConfigStore,
    private modrinth: ModrinthService,
    private curseforge: CurseforgeService
  ) {}

  async list(instanceId: string): Promise<InstalledMod[]> {
    const instance = this.requireInstance(instanceId)
    const dir = this.ensureModsDir(instanceId)
    let records = this.readRecords(instanceId)
    let changed = false
    const keep: InstalledMod[] = []
    for (const record of records) {
      const enabledPath = join(dir, record.fileName)
      const disabledPath = `${enabledPath}.disabled`
      if (!existsSync(enabledPath) && !existsSync(disabledPath)) {
        changed = true
        continue
      }
      const enabled = existsSync(enabledPath)
      if (enabled !== record.enabled) {
        record.enabled = enabled
        changed = true
      }
      keep.push(record)
    }
    const known = new Set(keep.map((r) => r.fileName))
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.jar') && !file.endsWith('.jar.disabled')) continue
      const fileName = file.endsWith('.disabled') ? file.slice(0, -9) : file
      if (known.has(fileName)) continue
      const path = join(dir, fileName)
      const finalPath = existsSync(path) ? path : `${path}.disabled`
      let size = 0
      try {
        size = statSync(finalPath).size
      } catch {
        /* ignore */
      }
      keep.push({
        id: randomUUID(),
        fileName,
        name: basename(fileName, '.jar').replace(/[-_]+/g, ' '),
        source: 'local',
        enabled: existsSync(path),
        size,
        installedAt: Date.now()
      })
      known.add(fileName)
      changed = true
    }
    keep.sort((a, b) => a.name.localeCompare(b.name))
    if (changed) this.writeRecords(instanceId, keep)
    this.syncModCount(instanceId, keep.length)
    return keep
  }

  async installModrinth(
    projectId: string,
    instanceId: string,
    versionId?: string
  ): Promise<InstallResult> {
    const instance = this.requireModdedInstance(instanceId)
    const task = tasks.start('install', `Installing mod`, 'Resolving dependencies', instanceId)
    try {
      const plan = await this.buildModrinthPlan(projectId, instance, versionId)
      const installed = await this.executePlan(instanceId, plan, task)
      task.done(
        plan.length > 1
          ? `Installed ${plan[0].name} + ${plan.length - 1} dependenc${plan.length === 2 ? 'y' : 'ies'}`
          : `Installed ${plan[0]?.name ?? 'mod'}`
      )
      return { installed, skipped: [] }
    } catch (error) {
      task.fail(errorMessage(error))
      throw error
    }
  }

  async installModrinthBundle(
    projectIds: string[],
    instanceId: string
  ): Promise<BundleInstallResult> {
    const instance = this.requireModdedInstance(instanceId)
    const unique = [...new Set(projectIds.filter(Boolean))]
    const task = tasks.start('install', 'Installing OneClient', `${unique.length} client mods`, instanceId)
    const installed: InstalledMod[] = []
    const skipped: { projectId: string; error: string }[] = []
    try {
      for (let i = 0; i < unique.length; i++) {
        const projectId = unique[i]
        task.detail(`Resolving ${i + 1} of ${unique.length}`)
        try {
          const plan = await this.buildModrinthPlan(projectId, instance)
          const rangeStart = (i / unique.length) * 100
          const rangeEnd = ((i + 1) / unique.length) * 100
          if (plan.length > 0) {
            const added = await this.executePlan(instanceId, plan, task, rangeStart, rangeEnd)
            installed.push(...added)
          }
        } catch (error) {
          skipped.push({ projectId, error: errorMessage(error) })
        }
        task.progress(
          ((i + 1) / unique.length) * 100,
          `${installed.length} installed${skipped.length ? ` · ${skipped.length} skipped` : ''}`
        )
      }
      if (installed.length === 0 && skipped.length > 0) {
        task.fail('No OneClient mods could be installed')
      } else {
        task.done(
          `Installed ${installed.length} mod${installed.length === 1 ? '' : 's'}${
            skipped.length ? ` · ${skipped.length} skipped` : ''
          }`
        )
      }
      return { installed, skipped }
    } catch (error) {
      task.fail(errorMessage(error))
      throw error
    }
  }

  async installCurseforge(
    modId: string,
    instanceId: string,
    fileId?: string
  ): Promise<InstallResult> {
    const instance = this.requireModdedInstance(instanceId)
    const task = tasks.start('install', 'Installing mod', 'Resolving dependencies', instanceId)
    try {
      const plan = await this.buildCurseforgePlan(modId, instance, fileId)
      const installed = await this.executePlan(instanceId, plan, task)
      task.done(
        plan.length > 1
          ? `Installed ${plan[0].name} + ${plan.length - 1} dependenc${plan.length === 2 ? 'y' : 'ies'}`
          : `Installed ${plan[0]?.name ?? 'mod'}`
      )
      return { installed, skipped: [] }
    } catch (error) {
      task.fail(errorMessage(error))
      throw error
    }
  }

  async toggle(instanceId: string, modId: string, enabled: boolean): Promise<InstalledMod[]> {
    const dir = this.ensureModsDir(instanceId)
    const records = this.readRecords(instanceId)
    const record = records.find((r) => r.id === modId)
    if (!record) throw new Error('That mod is no longer installed.')
    const from = join(dir, record.enabled ? record.fileName : `${record.fileName}.disabled`)
    const to = join(dir, enabled ? record.fileName : `${record.fileName}.disabled`)
    if (existsSync(from) && from !== to) renameSync(from, to)
    record.enabled = enabled
    this.writeRecords(instanceId, records)
    return this.list(instanceId)
  }

  async remove(instanceId: string, modId: string): Promise<InstalledMod[]> {
    const dir = this.ensureModsDir(instanceId)
    const records = this.readRecords(instanceId)
    const record = records.find((r) => r.id === modId)
    if (!record) throw new Error('That mod is no longer installed.')
    for (const path of [join(dir, record.fileName), join(dir, `${record.fileName}.disabled`)]) {
      try {
        if (existsSync(path)) unlinkSync(path)
      } catch {
        /* ignore */
      }
    }
    this.writeRecords(
      instanceId,
      records.filter((r) => r.id !== modId)
    )
    return this.list(instanceId)
  }

  async importFiles(instanceId: string, paths: string[]): Promise<InstalledMod[]> {
    this.requireModdedInstance(instanceId)
    const dir = this.ensureModsDir(instanceId)
    const jars = paths.filter((p) => extname(p).toLowerCase() === '.jar' && existsSync(p))
    if (jars.length === 0) return this.list(instanceId)
    const task = tasks.start('import', 'Importing mods', `${jars.length} file${jars.length === 1 ? '' : 's'}`, instanceId)
    const records = this.readRecords(instanceId)
    let index = 0
    for (const sourcePath of jars) {
      const fileName = this.uniqueFileName(dir, sanitizeFileName(basename(sourcePath)), records)
      copyFileSync(sourcePath, join(dir, fileName))
      records.push({
        id: randomUUID(),
        fileName,
        name: basename(fileName, '.jar').replace(/[-_]+/g, ' '),
        source: 'local',
        enabled: true,
        size: statSync(sourcePath).size,
        installedAt: Date.now()
      })
      index++
      task.progress((index / jars.length) * 100, `Imported ${basename(sourcePath)}`)
    }
    this.writeRecords(instanceId, records)
    task.done(`Imported ${jars.length} mod${jars.length === 1 ? '' : 's'}`)
    return this.list(instanceId)
  }

  async modsDirectory(instanceId: string): Promise<string> {
    return this.ensureModsDir(instanceId)
  }

  private async buildModrinthPlan(
    projectId: string,
    instance: Instance,
    versionId?: string
  ): Promise<InstallPlanItem[]> {
    const installed = new Set(
      this.readRecords(instance.id)
        .filter((r) => r.projectId)
        .map((r) => `modrinth:${r.projectId}`)
    )
    const plan: InstallPlanItem[] = []
    const queue: { projectId: string; versionId?: string }[] = [{ projectId, versionId }]
    const seen = new Set<string>()
    let guard = 0
    while (queue.length > 0 && guard < 12) {
      guard++
      const next = queue.shift()!
      const info = await this.modrinth.getProjectInfo(next.projectId)
      if (seen.has(info.id)) continue
      seen.add(info.id)
      if (!next.versionId && installed.has(`modrinth:${info.id}`)) continue
      const { version, file } = await this.modrinth.resolveFile(
        next.projectId,
        instance.gameVersion,
        instance.loader,
        next.versionId
      )
      plan.push({
        source: 'modrinth',
        projectId: info.id,
        versionId: version.id,
        name: info.title,
        iconUrl: info.iconUrl,
        projectUrl: `https://modrinth.com/mod/${info.slug}`,
        versionNumber: version.version_number,
        fileName: sanitizeFileName(file.filename),
        size: file.size,
        url: file.url
      })
      for (const dep of version.dependencies) {
        if (dep.dependency_type !== 'required' || !dep.project_id) continue
        if (seen.has(dep.project_id)) continue
        if (installed.has(`modrinth:${dep.project_id}`)) continue
        queue.push({ projectId: dep.project_id, versionId: dep.version_id ?? undefined })
      }
    }
    return plan
  }

  private async buildCurseforgePlan(
    modId: string,
    instance: Instance,
    fileId?: string
  ): Promise<InstallPlanItem[]> {
    const installed = new Set(
      this.readRecords(instance.id)
        .filter((r) => r.projectId)
        .map((r) => `curseforge:${r.projectId}`)
    )
    const first = await this.curseforge.resolveFile(
      modId,
      instance.gameVersion,
      instance.loader,
      fileId
    )
    const firstInfo = await this.curseforge.getModInfo(modId)
    const plan: InstallPlanItem[] = []
    const makeItem = async (
      rawFile: Awaited<ReturnType<CurseforgeService['resolveFile']>>,
      info: { name: string; iconUrl?: string; slug: string; id: string }
    ): Promise<InstallPlanItem> => ({
      source: 'curseforge',
      projectId: info.id,
      versionId: String(rawFile.id),
      name: info.name,
      iconUrl: info.iconUrl,
      projectUrl: `https://www.curseforge.com/minecraft/mc-mods/${info.slug}`,
      versionNumber: rawFile.displayName,
      fileName: sanitizeFileName(rawFile.fileName),
      size: rawFile.fileLength,
      url: await this.curseforge.downloadUrl(info.id, rawFile)
    })
    plan.push(await makeItem(first, { ...firstInfo, slug: firstInfo.slug, id: String(firstInfo.id) }))
    for (const dep of first.dependencies ?? []) {
      if (dep.relationType !== 3) continue
      const depId = String(dep.modId)
      if (installed.has(`curseforge:${depId}`)) continue
      try {
        const info = await this.curseforge.getModInfo(depId)
        const file = await this.curseforge.resolveFile(depId, instance.gameVersion, instance.loader)
        plan.push(await makeItem(file, { ...info, id: String(info.id) }))
      } catch {
        /* optional dependency resolution failure should not block the install */
      }
    }
    return plan
  }

  private async executePlan(
    instanceId: string,
    plan: InstallPlanItem[],
    task: TaskHandle,
    rangeStart = 0,
    rangeEnd = 100
  ): Promise<InstalledMod[]> {
    if (plan.length === 0) return this.list(instanceId)
    const dir = this.ensureModsDir(instanceId)
    let records = this.readRecords(instanceId)
    const installed: InstalledMod[] = []
    for (let i = 0; i < plan.length; i++) {
      const item = plan[i]
      const existing = records.find(
        (r) => r.projectId && r.projectId === item.projectId && r.source === item.source
      )
      if (existing) {
        for (const p of [join(dir, existing.fileName), join(dir, `${existing.fileName}.disabled`)]) {
          try {
            if (existsSync(p)) unlinkSync(p)
          } catch {
            /* ignore */
          }
        }
        records = records.filter((r) => r.id !== existing.id)
      }
      const fileName = this.uniqueFileName(dir, item.fileName, records)
      const step = (rangeEnd - rangeStart) / plan.length
      const baseProgress = rangeStart + (i / plan.length) * (rangeEnd - rangeStart)
      task.progress(baseProgress, `Downloading ${item.name}`)
      await downloadToFile(item.url, join(dir, fileName), {
        onProgress: (received, total) => {
          const fraction = total > 0 ? received / total : 0.5
          task.progress(
            Math.min(rangeEnd - 1, baseProgress + fraction * step * 0.96),
            `Downloading ${item.name} · ${(fraction * 100).toFixed(0)}%`
          )
        }
      })
      const record: InstalledMod = {
        id: randomUUID(),
        fileName,
        name: item.name,
        source: item.source,
        projectId: item.projectId,
        versionId: item.versionId,
        versionNumber: item.versionNumber,
        iconUrl: item.iconUrl,
        projectUrl: item.projectUrl,
        enabled: true,
        size: existsSync(join(dir, fileName)) ? statSync(join(dir, fileName)).size : item.size,
        installedAt: Date.now()
      }
      records.push(record)
      installed.push(record)
      this.writeRecords(instanceId, records)
    }
    this.syncModCount(instanceId, records.length)
    return installed
  }

  private uniqueFileName(dir: string, wanted: string, records: InstalledMod[]): string {
    const safe = wanted.toLowerCase().endsWith('.jar') ? wanted : `${wanted}.jar`
    const base = safe.slice(0, -4)
    let candidate = safe
    let counter = 2
    const owned = new Set(records.map((r) => r.fileName.toLowerCase()))
    while (
      (existsSync(join(dir, candidate)) || owned.has(candidate.toLowerCase())) &&
      counter < 100
    ) {
      candidate = `${base} (${counter}).jar`
      counter++
    }
    return candidate
  }

  private ensureModsDir(instanceId: string): string {
    const dir = this.config.modsDir(instanceId)
    mkdirSync(dir, { recursive: true })
    mkdirSync(join(this.config.instanceDir(instanceId), 'saves'), { recursive: true })
    return dir
  }

  private requireInstance(instanceId: string): Instance {
    const instance = this.config.getInstance(instanceId)
    if (!instance) throw new Error('Instance not found.')
    return instance
  }

  private requireModdedInstance(instanceId: string): Instance {
    const instance = this.requireInstance(instanceId)
    if (instance.loader === 'vanilla') {
      throw new Error(
        'Vanilla Minecraft cannot load mods. Create or select an instance with Fabric, Forge, NeoForge, or Quilt.'
      )
    }
    return instance
  }

  private readRecords(instanceId: string): InstalledMod[] {
    const path = join(this.ensureModsDir(instanceId), META_FILE)
    if (!existsSync(path)) return []
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'))
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  private writeRecords(instanceId: string, records: InstalledMod[]): void {
    const path = join(this.ensureModsDir(instanceId), META_FILE)
    writeFileSync(path, JSON.stringify(records, null, 2))
    this.syncModCount(instanceId, records.length)
  }

  private syncModCount(instanceId: string, count: number): void {
    const instance = this.config.getInstance(instanceId)
    if (!instance || instance.modCount === count) return
    const instances = this.config.get().instances.map((i) =>
      i.id === instanceId ? { ...i, modCount: count } : i
    )
    this.config.setInstances(instances)
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
