import { randomUUID } from 'node:crypto'
import {
  imageStudioJobSchema,
  type ImageStudioJob,
  type StudioImageBytes
} from '../../../shared/tavro-tools/image-studio-contract'
import type { ToolDatabasePort } from '../tavro-tool-database-protocol'
import { contentSHA256 } from '../tavro-tool-files'
import type { ImageRunResult } from './codex-image-run'

const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } as const

export const IMAGE_STUDIO_SCHEMA = `
      CREATE TABLE IF NOT EXISTS image_jobs (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS image_jobs_recent ON image_jobs (created_at DESC);
      CREATE TABLE IF NOT EXISTS image_files (
        job_id TEXT NOT NULL, id TEXT NOT NULL, content BLOB NOT NULL, PRIMARY KEY (job_id, id),
        FOREIGN KEY (job_id) REFERENCES image_jobs(id)
      );
    `

export class ImageStudioStore {
  constructor(private readonly db: ToolDatabasePort) {}

  async list(): Promise<ImageStudioJob[]> {
    return (
      await this.db.all('SELECT body FROM image_jobs ORDER BY created_at DESC, id DESC LIMIT 100')
    ).map((row) => imageStudioJobSchema.parse(JSON.parse(String(row.body))))
  }

  async get(id: string): Promise<ImageStudioJob | undefined> {
    const row = await this.db.get('SELECT body FROM image_jobs WHERE id = ?', [id])
    return row ? imageStudioJobSchema.parse(JSON.parse(String(row.body))) : undefined
  }

  async save(job: ImageStudioJob): Promise<void> {
    await this.db.write([
      {
        sql: `INSERT INTO image_jobs (id, created_at, body) VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET body = excluded.body`,
        parameters: [job.id, job.createdAt, JSON.stringify(job)]
      }
    ])
  }

  async saveImage(
    job: ImageStudioJob,
    image: Extract<ImageRunResult, { state: 'completed' }>,
    accountName: string
  ): Promise<ImageStudioJob> {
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
    await this.db.write([
      {
        sql: 'INSERT INTO image_files (job_id, id, content) VALUES (?, ?, ?)',
        parameters: [job.id, id, bytes]
      },
      {
        sql: 'UPDATE image_jobs SET body = ? WHERE id = ?',
        parameters: [JSON.stringify(next), job.id],
        requireChanges: 1
      }
    ])
    return next
  }

  async file(jobId: string, imageId: string, revision: string): Promise<StudioImageBytes> {
    const image = (await this.get(jobId))?.images.find(
      (entry) => entry.id === imageId && entry.sha256 === revision
    )
    const row =
      image &&
      (await this.db.get('SELECT content FROM image_files WHERE job_id = ? AND id = ?', [
        jobId,
        imageId
      ]))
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

  async removeJob(jobId: string): Promise<void> {
    await this.db.write([
      { sql: 'DELETE FROM image_files WHERE job_id = ?', parameters: [jobId] },
      { sql: 'DELETE FROM image_jobs WHERE id = ?', parameters: [jobId] }
    ])
  }
}
