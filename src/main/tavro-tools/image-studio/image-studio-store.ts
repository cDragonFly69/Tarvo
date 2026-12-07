import { randomUUID } from 'node:crypto'
import {
  imageStudioJobSchema,
  type ImageStudioJob,
  type StudioImageBytes
} from '../../../shared/tavro-tools/image-studio-contract'
import type SyncDatabase from '../../sqlite/sync-database'
import { contentSHA256 } from '../knowledge/knowledge-card'
import type { ImageRunResult } from './codex-image-run'

const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } as const

export class ImageStudioStore {
  constructor(private readonly db: SyncDatabase) {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS image_jobs (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS image_jobs_recent ON image_jobs (created_at DESC);
      CREATE TABLE IF NOT EXISTS image_files (
        job_id TEXT NOT NULL, id TEXT NOT NULL, content BLOB NOT NULL, PRIMARY KEY (job_id, id),
        FOREIGN KEY (job_id) REFERENCES image_jobs(id)
      );
    `)
  }

  list(): ImageStudioJob[] {
    return this.db
      .prepare('SELECT body FROM image_jobs ORDER BY created_at DESC, id DESC LIMIT 100')
      .all()
      .map((row) => imageStudioJobSchema.parse(JSON.parse(String(row.body))))
  }

  get(id: string): ImageStudioJob | undefined {
    const row = this.db.prepare('SELECT body FROM image_jobs WHERE id = ?').get(id)
    return row ? imageStudioJobSchema.parse(JSON.parse(String(row.body))) : undefined
  }

  save(job: ImageStudioJob): void {
    this.db
      .prepare(
        `INSERT INTO image_jobs (id, created_at, body) VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET body = excluded.body`
      )
      .run(job.id, job.createdAt, JSON.stringify(job))
  }

  saveImage(
    job: ImageStudioJob,
    image: Extract<ImageRunResult, { state: 'completed' }>,
    accountName: string
  ): ImageStudioJob {
    const { mime, bytes } = image
    const id = randomUUID()
    const next = {
      ...job,
      images: [
        ...job.images,
        {
          id,
          name: `图片-${job.images.length + 1}.${EXTENSIONS[mime]}`,
          mime,
          bytes: bytes.length,
          sha256: contentSHA256(bytes),
          accountName
        }
      ]
    }
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db
        .prepare('INSERT INTO image_files (job_id, id, content) VALUES (?, ?, ?)')
        .run(job.id, id, bytes)
      this.save(next)
      this.db.exec('COMMIT')
      return next
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  file(jobId: string, imageId: string, revision: string): StudioImageBytes {
    const image = this.get(jobId)?.images.find(
      (entry) => entry.id === imageId && entry.sha256 === revision
    )
    const row =
      image &&
      this.db
        .prepare('SELECT content FROM image_files WHERE job_id = ? AND id = ?')
        .get(jobId, imageId)
    if (
      !image ||
      !(row?.content instanceof Uint8Array) ||
      row.content.length !== image.bytes ||
      contentSHA256(row.content) !== revision
    ) {
      throw new Error('图片不存在，或内容与生图回执不一致。')
    }
    return { mime: image.mime, bytes: row.content }
  }

  removeJob(jobId: string): void {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.prepare('DELETE FROM image_files WHERE job_id = ?').run(jobId)
      this.db.prepare('DELETE FROM image_jobs WHERE id = ?').run(jobId)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
}
