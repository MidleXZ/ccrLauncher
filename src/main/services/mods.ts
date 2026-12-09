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
  ContentType,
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

const META_FILES: Record<ContentType, string> = {
  mod: '.ccr-mods.json',
  shader: '.ccr-shaders.json',
  resourcepack: '.ccr-resourcepacks.json',
  datapack: '.ccr-datapacks.json'
}

const FILE_EXT: Record<ContentType, string> = {
  mod: '.jar',
  shader: '.zip',
  resourcepack: '.zip',
  datapack: '.zip'
}

const CONTENT_LABELS: Record<ContentType, { singular: string; plural: string; cfSlug: string }> = {
  mod: { singular: 'mod', plural: 'mods', cfSlug: 'mc-mods' },
  shader: { singular: 'shader', plural: 'shaders', cfSlug: 'shaders' },
  resourcepack: { singular: 'resource pack', plural: 'resource packs', cfSlug: 'texture-packs' },
  datapack: { singular: 'data pack', plural: 'data packs', cfSlug: 'data-packs' }
}

export class ModsService {
  constructor(
    private config: ConfigStore,
    private modrinth: ModrinthService,
    private curseforge: CurseforgeService
  ) {}

  async list(instanceId: string, contentType: ContentType = 'mod'): Promise<InstalledMod[]> {
    this.requireInstance(instanceId)
    const dir = this.ensureContentDir(instanceId, contentType)
    const ext = FILE_EXT[contentType]
    const disabledExt = `${ext}.disabled`
    const records = this.readRecords(instanceId, contentType)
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
      record.contentType = contentType
      keep.push(record)
    }
    const known = new Set(keep.map((r) => r.fileName))
    for (const file of readdirSync(dir)) {
      const lower = file.toLowerCase()
      if (!lower.endsWith(ext) && !lower.endsWith(disabledExt)) continue
      const fileName = lower.endsWith('.disabled') ? file.slice(0, -9) : file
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
        name: basename(fileName, extname(fileName)).replace(/[-_]+/g, ' '),
        source: 'local',
        contentType,
        enabled: existsSync(path),
        size,
        installedAt: Date.now()
      })
      known.add(fileName)
      changed = true
    }
    keep.sort((a, b) => a.name.localeCompare(b.name))
    if (changed) this.writeRecords(instanceId, keep, contentType)
    if (contentType === 'mod') this.syncModCount(instanceId, keep.length)
    if (contentType === 'datapack') this.syncDataPacksToWorlds(instanceId, keep)
    return keep
  }

  async installModrinth(
    projectId: string,
    instanceId: string,
    versionId?: string,
    contentType: ContentType = 'mod'
  ): Promise<InstallResult> {
    const instance =
      contentType === 'mod'
        ? this.requireModdedInstance(instanceId)
        : this.requireInstance(instanceId)
    const label = CONTENT_LABELS[contentType]
    const task = tasks.start(
      'install',
      `Installing ${label.singular}`,
      contentType === 'mod' ? 'Resolving dependencies' : 'Preparing download',
      instanceId
    )
    try {
      const plan = await this.buildModrinthPlan(projectId, instance, versionId, contentType)
      const installed = await this.executePlan(instanceId, plan, task, 0, 100, contentType)
      if (contentType === 'datapack') {
        this.syncDataPacksToWorlds(instanceId)
      }
      task.done(
        plan.length > 1
          ? `Installed ${plan[0].name} + ${plan.length - 1} dependenc${plan.length === 2 ? 'y' : 'ies'}`
          : `Installed ${plan[0]?.name ?? label.singular}`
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
            const added = await this.executePlan(instanceId, plan, task, rangeStart, rangeEnd, 'mod')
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
    fileId?: string,
    contentType: ContentType = 'mod'
  ): Promise<InstallResult> {
    const instance =
      contentType === 'mod'
        ? this.requireModdedInstance(instanceId)
        : this.requireInstance(instanceId)
    const label = CONTENT_LABELS[contentType]
    const task = tasks.start(
      'install',
      `Installing ${label.singular}`,
      contentType === 'mod' ? 'Resolving dependencies' : 'Preparing download',
      instanceId
    )
    try {
      const plan = await this.buildCurseforgePlan(modId, instance, fileId, contentType)
      const installed = await this.executePlan(instanceId, plan, task, 0, 100, contentType)
      if (contentType === 'datapack') {
        this.syncDataPacksToWorlds(instanceId)
      }
      task.done(
        plan.length > 1
          ? `Installed ${plan[0].name} + ${plan.length - 1} dependenc${plan.length === 2 ? 'y' : 'ies'}`
          : `Installed ${plan[0]?.name ?? label.singular}`
      )
      return { installed, skipped: [] }
    } catch (error) {
      task.fail(errorMessage(error))
      throw error
    }
  }

  async toggle(
    instanceId: string,
    modId: string,
    enabled: boolean,
    contentType: ContentType = 'mod'
  ): Promise<InstalledMod[]> {
    const dir = this.ensureContentDir(instanceId, contentType)
    const records = this.readRecords(instanceId, contentType)
    const record = records.find((r) => r.id === modId)
    if (!record) throw new Error(`That ${CONTENT_LABELS[contentType].singular} is no longer installed.`)
    const from = join(dir, record.enabled ? record.fileName : `${record.fileName}.disabled`)
    const to = join(dir, enabled ? record.fileName : `${record.fileName}.disabled`)
    if (existsSync(from) && from !== to) renameSync(from, to)
    record.enabled = enabled
    this.writeRecords(instanceId, records, contentType)
    return this.list(instanceId, contentType)
  }

  async remove(
    instanceId: string,
    modId: string,
    contentType: ContentType = 'mod'
  ): Promise<InstalledMod[]> {
    const dir = this.ensureContentDir(instanceId, contentType)
    const records = this.readRecords(instanceId, contentType)
    const record = records.find((r) => r.id === modId)
    if (!record) throw new Error(`That ${CONTENT_LABELS[contentType].singular} is no longer installed.`)
    for (const path of [join(dir, record.fileName), join(dir, `${record.fileName}.disabled`)]) {
      try {
        if (existsSync(path)) unlinkSync(path)
      } catch {
        /* ignore */
      }
    }
    if (contentType === 'datapack') {
      this.removeDataPackFromWorlds(instanceId, record.fileName)
    }
    this.writeRecords(
      instanceId,
      records.filter((r) => r.id !== modId),
      contentType
    )
    return this.list(instanceId, contentType)
  }

  async importFiles(
    instanceId: string,
    paths: string[],
    contentType: ContentType = 'mod'
  ): Promise<InstalledMod[]> {
    if (contentType === 'mod') {
      this.requireModdedInstance(instanceId)
    } else {
      this.requireInstance(instanceId)
    }
    const dir = this.ensureContentDir(instanceId, contentType)
    const ext = FILE_EXT[contentType]
    const label = CONTENT_LABELS[contentType]
    const files = paths.filter((p) => extname(p).toLowerCase() === ext && existsSync(p))
    if (files.length === 0) return this.list(instanceId, contentType)
    const task = tasks.start(
      'import',
      `Importing ${label.plural}`,
      `${files.length} file${files.length === 1 ? '' : 's'}`,
      instanceId
    )
    const records = this.readRecords(instanceId, contentType)
    let index = 0
    for (const sourcePath of files) {
      const fileName = this.uniqueFileName(dir, sanitizeFileName(basename(sourcePath)), records, contentType)
      copyFileSync(sourcePath, join(dir, fileName))
      records.push({
        id: randomUUID(),
        fileName,
        name: basename(fileName, extname(fileName)).replace(/[-_]+/g, ' '),
        source: 'local',
        contentType,
        enabled: true,
        size: statSync(sourcePath).size,
        installedAt: Date.now()
      })
      index++
      task.progress((index / files.length) * 100, `Imported ${basename(sourcePath)}`)
    }
    this.writeRecords(instanceId, records, contentType)
    task.done(`Imported ${files.length} ${files.length === 1 ? label.singular : label.plural}`)
    return this.list(instanceId, contentType)
  }

  async modsDirectory(instanceId: string, contentType: ContentType = 'mod'): Promise<string> {
    return this.ensureContentDir(instanceId, contentType)
  }

  private async buildModrinthPlan(
    projectId: string,
    instance: Instance,
    versionId?: string,
    contentType: ContentType = 'mod'
  ): Promise<InstallPlanItem[]> {
    const installed = new Set(
      this.readRecords(instance.id, contentType)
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
        next.versionId,
        contentType
      )
      plan.push({
        source: 'modrinth',
        projectId: info.id,
        versionId: version.id,
        name: info.title,
        iconUrl: info.iconUrl,
        projectUrl: `https://modrinth.com/${contentType}/${info.slug}`,
        versionNumber: version.version_number,
        fileName: sanitizeFileName(file.filename),
        size: file.size,
        url: file.url
      })
      if (contentType === 'mod') {
        for (const dep of version.dependencies) {
          if (dep.dependency_type !== 'required' || !dep.project_id) continue
          if (seen.has(dep.project_id)) continue
          if (installed.has(`modrinth:${dep.project_id}`)) continue
          queue.push({ projectId: dep.project_id, versionId: dep.version_id ?? undefined })
        }
      }
    }
    return plan
  }

  private async buildCurseforgePlan(
    modId: string,
    instance: Instance,
    fileId?: string,
    contentType: ContentType = 'mod'
  ): Promise<InstallPlanItem[]> {
    const installed = new Set(
      this.readRecords(instance.id, contentType)
        .filter((r) => r.projectId)
        .map((r) => `curseforge:${r.projectId}`)
    )
    const first = await this.curseforge.resolveFile(
      modId,
      instance.gameVersion,
      instance.loader,
      fileId,
      contentType
    )
    const firstInfo = await this.curseforge.getModInfo(modId)
    const plan: InstallPlanItem[] = []
    const cfSlug = CONTENT_LABELS[contentType].cfSlug
    const makeItem = async (
      rawFile: Awaited<ReturnType<CurseforgeService['resolveFile']>>,
      info: { name: string; iconUrl?: string; slug: string; id: string }
    ): Promise<InstallPlanItem> => ({
      source: 'curseforge',
      projectId: info.id,
      versionId: String(rawFile.id),
      name: info.name,
      iconUrl: info.iconUrl,
      projectUrl: `https://www.curseforge.com/minecraft/${cfSlug}/${info.slug}`,
      versionNumber: rawFile.displayName,
      fileName: sanitizeFileName(rawFile.fileName),
      size: rawFile.fileLength,
      url: await this.curseforge.downloadUrl(info.id, rawFile)
    })
    plan.push(await makeItem(first, { ...firstInfo, slug: firstInfo.slug, id: String(firstInfo.id) }))
    if (contentType === 'mod') {
      for (const dep of first.dependencies ?? []) {
        if (dep.relationType !== 3) continue
        const depId = String(dep.modId)
        if (installed.has(`curseforge:${depId}`)) continue
        try {
          const info = await this.curseforge.getModInfo(depId)
          const file = await this.curseforge.resolveFile(depId, instance.gameVersion, instance.loader, undefined, 'mod')
          plan.push(await makeItem(file, { ...info, id: String(info.id) }))
        } catch {
          /* optional dependency resolution failure should not block the install */
        }
      }
    }
    return plan
  }

  private async executePlan(
    instanceId: string,
    plan: InstallPlanItem[],
    task: TaskHandle,
    rangeStart = 0,
    rangeEnd = 100,
    contentType: ContentType = 'mod'
  ): Promise<InstalledMod[]> {
    if (plan.length === 0) return this.list(instanceId, contentType)
    const dir = this.ensureContentDir(instanceId, contentType)
    let records = this.readRecords(instanceId, contentType)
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
        if (contentType === 'datapack') {
          this.removeDataPackFromWorlds(instanceId, existing.fileName)
        }
        records = records.filter((r) => r.id !== existing.id)
      }
      const fileName = this.uniqueFileName(dir, item.fileName, records, contentType)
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
        contentType,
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
      this.writeRecords(instanceId, records, contentType)
    }
    if (contentType === 'mod') this.syncModCount(instanceId, records.length)
    return installed
  }

  private uniqueFileName(
    dir: string,
    wanted: string,
    records: InstalledMod[],
    contentType: ContentType = 'mod'
  ): string {
    const ext = FILE_EXT[contentType]
    const safe = wanted.toLowerCase().endsWith(ext) ? wanted : `${wanted}${ext}`
    const base = safe.slice(0, -ext.length)
    let candidate = safe
    let counter = 2
    const owned = new Set(records.map((r) => r.fileName.toLowerCase()))
    while (
      (existsSync(join(dir, candidate)) || owned.has(candidate.toLowerCase())) &&
      counter < 100
    ) {
      candidate = `${base} (${counter})${ext}`
      counter++
    }
    return candidate
  }

  private ensureContentDir(instanceId: string, contentType: ContentType = 'mod'): string {
    const dir = this.config.contentDir(instanceId, contentType)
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

  private readRecords(instanceId: string, contentType: ContentType = 'mod'): InstalledMod[] {
    const path = join(this.ensureContentDir(instanceId, contentType), META_FILES[contentType])
    if (!existsSync(path)) return []
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'))
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  private writeRecords(
    instanceId: string,
    records: InstalledMod[],
    contentType: ContentType = 'mod'
  ): void {
    const path = join(this.ensureContentDir(instanceId, contentType), META_FILES[contentType])
    writeFileSync(path, JSON.stringify(records, null, 2))
    if (contentType === 'mod') this.syncModCount(instanceId, records.length)
  }

  private syncModCount(instanceId: string, count: number): void {
    const instance = this.config.getInstance(instanceId)
    if (!instance || instance.modCount === count) return
    const instances = this.config.get().instances.map((i) =>
      i.id === instanceId ? { ...i, modCount: count } : i
    )
    this.config.setInstances(instances)
  }

  syncDataPacksToWorlds(instanceId: string, records?: InstalledMod[]): void {
    try {
      const savesDir = join(this.config.instanceDir(instanceId), 'saves')
      if (!existsSync(savesDir)) return
      const dataPacksDir = this.ensureContentDir(instanceId, 'datapack')
      const items = records ?? this.readRecords(instanceId, 'datapack')
      for (const entry of readdirSync(savesDir)) {
        const worldDir = join(savesDir, entry)
        try {
          if (!statSync(worldDir).isDirectory()) continue
        } catch {
          continue
        }
        const worldDataPacks = join(worldDir, 'datapacks')
        mkdirSync(worldDataPacks, { recursive: true })
        for (const item of items) {
          const src = join(dataPacksDir, item.fileName)
          const dst = join(worldDataPacks, item.fileName)
          try {
            if (item.enabled && existsSync(src)) {
              if (!existsSync(dst)) copyFileSync(src, dst)
            } else if (existsSync(dst)) {
              unlinkSync(dst)
            }
          } catch {
            /* ignore world copy error */
          }
        }
      }
    } catch {
      /* ignore */
    }
  }

  private removeDataPackFromWorlds(instanceId: string, fileName: string): void {
    try {
      const savesDir = join(this.config.instanceDir(instanceId), 'saves')
      if (!existsSync(savesDir)) return
      for (const entry of readdirSync(savesDir)) {
        const dst = join(savesDir, entry, 'datapacks', fileName)
        try {
          if (existsSync(dst)) unlinkSync(dst)
        } catch {
          /* ignore */
        }
      }
    } catch {
      /* ignore */
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
