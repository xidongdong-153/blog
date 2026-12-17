import type { ProjectUpdatePatch } from './projects.repository'
import type {
  AdminProjectListResult,
  ManagedProject,
  ProjectInput,
  ProjectPatchInput,
  PublicProject,
} from '@/lib/projects'
import type { AppDatabase } from '@/server/infra/db/client'
import type { ProjectRecord } from '@/server/infra/db/schema/projects'
import { randomUUID } from 'node:crypto'
import { DEFAULT_PROJECTS } from '@/lib/projects'
import { db as defaultDb } from '@/server/infra/db/client'
import {
  deleteProjectRecordById,
  findProjectById,
  hasAnyProjectRecord,
  insertProjectRecord,
  insertProjectRecords,
  listAllProjectRecords,
  updateProjectRecordById,
} from './projects.repository'

export class ProjectsServiceError extends Error {
  constructor(
    message: string,
    readonly statusCode: 400 | 404 | 409 = 400,
  ) {
    super(message)
    this.name = 'ProjectsServiceError'
  }
}

function toPublicProject(record: ProjectRecord): PublicProject {
  return {
    id: record.id,
    title: record.title,
    description: record.description,
    tags: Array.isArray(record.tags) ? record.tags : [],
    href: record.href ?? null,
    github: record.github ?? null,
    period: record.period,
    status: record.status,
  }
}

function toManagedProject(record: ProjectRecord): ManagedProject {
  return {
    ...toPublicProject(record),
    sortOrder: record.sortOrder,
    visible: record.visible,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

/**
 * 读取公开展示的项目列表（按 sortOrder DESC, updatedAt DESC）。
 * 当项目表为空或数据库查询异常时，安全回退 DEFAULT_PROJECTS，确保公开页永不空白。
 */
export async function listPublicProjects(database: AppDatabase = defaultDb): Promise<PublicProject[]> {
  try {
    const rows = await listAllProjectRecords(database)

    if (rows.length === 0) {
      return DEFAULT_PROJECTS
    }

    return rows.filter((row) => row.visible).map(toPublicProject)
  } catch (error) {
    console.error('[Projects] 读取公开项目失败，回退默认项目:', error)
    return DEFAULT_PROJECTS
  }
}

export async function listAdminProjects(database: AppDatabase = defaultDb): Promise<AdminProjectListResult> {
  const rows = await listAllProjectRecords(database)

  const items = rows.map(toManagedProject)
  const visible = items.filter((item) => item.visible).length

  return {
    projects: items,
    counts: {
      all: items.length,
      visible,
      hidden: items.length - visible,
    },
    isEmpty: items.length === 0,
  }
}

export async function createAdminProject(
  input: ProjectInput,
  database: AppDatabase = defaultDb,
): Promise<ManagedProject> {
  const now = new Date().toISOString()
  const created = await insertProjectRecord(
    {
      id: randomUUID(),
      title: input.title,
      description: input.description,
      tags: input.tags,
      href: input.href,
      github: input.github,
      period: input.period,
      status: input.status,
      sortOrder: input.sortOrder,
      visible: input.visible,
      createdAt: now,
      updatedAt: now,
    },
    database,
  )

  return toManagedProject(created)
}

export async function updateAdminProject(
  id: string,
  input: ProjectPatchInput,
  database: AppDatabase = defaultDb,
): Promise<ManagedProject> {
  const existing = await findProjectById(id, database)
  if (!existing) {
    throw new ProjectsServiceError('项目不存在', 404)
  }

  const updateValues: ProjectUpdatePatch = {
    updatedAt: new Date().toISOString(),
  }

  if (input.title !== undefined) updateValues.title = input.title
  if (input.description !== undefined) updateValues.description = input.description
  if (input.tags !== undefined) updateValues.tags = input.tags
  if (input.href !== undefined) updateValues.href = input.href
  if (input.github !== undefined) updateValues.github = input.github
  if (input.period !== undefined) updateValues.period = input.period
  if (input.status !== undefined) updateValues.status = input.status
  if (input.sortOrder !== undefined) updateValues.sortOrder = input.sortOrder
  if (input.visible !== undefined) updateValues.visible = input.visible

  const updated = await updateProjectRecordById(id, updateValues, database)
  if (!updated) {
    throw new ProjectsServiceError('项目不存在', 404)
  }

  return toManagedProject(updated)
}

export async function deleteAdminProject(id: string, database: AppDatabase = defaultDb): Promise<{ id: string }> {
  const deleted = await deleteProjectRecordById(id, database)
  if (!deleted) {
    throw new ProjectsServiceError('项目不存在', 404)
  }
  return { id: deleted.id }
}

export async function seedDefaultProjects(database: AppDatabase = defaultDb): Promise<{
  inserted: number
  skipped: boolean
  data: AdminProjectListResult
}> {
  if (await hasAnyProjectRecord(database)) {
    return {
      inserted: 0,
      skipped: true,
      data: await listAdminProjects(database),
    }
  }

  const now = new Date().toISOString()
  const seedRows = DEFAULT_PROJECTS.map((project, index) => ({
    id: randomUUID(),
    title: project.title,
    description: project.description,
    tags: [...project.tags],
    href: project.href,
    github: project.github,
    period: project.period,
    status: project.status,
    sortOrder: (DEFAULT_PROJECTS.length - index) * 10,
    visible: true,
    createdAt: now,
    updatedAt: now,
  }))

  await insertProjectRecords(seedRows, database)

  return {
    inserted: seedRows.length,
    skipped: false,
    data: await listAdminProjects(database),
  }
}
