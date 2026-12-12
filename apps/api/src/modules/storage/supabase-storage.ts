import crypto from 'node:crypto';
import { AppError } from '../../plugins/error-handler.js';
import {
  assertAllowedMimeType,
  computeSha256,
  type StorageProvider,
  type StoredFile,
} from './local-storage.js';

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

export interface SupabaseStorageConfig {
  supabaseUrl: string;
  serviceRoleKey: string;
  bucket: string;
  fetchImpl?: typeof fetch;
}

/**
 * Stores receipts and Pix proofs inside a private Supabase Storage bucket.
 * Files are never publicly exposed; the backend streams them only after RBAC/ABAC checks.
 */
export class SupabaseStorage implements StorageProvider {
  private readonly baseUrl: string;
  private readonly serviceRoleKey: string;
  private readonly bucket: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config: SupabaseStorageConfig) {
    this.baseUrl = config.supabaseUrl.replace(/\/+$/, '');
    this.serviceRoleKey = config.serviceRoleKey.trim();
    this.bucket = config.bucket.trim();
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  private authHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.serviceRoleKey}`,
      apikey: this.serviceRoleKey,
      ...extra,
    };
  }

  private async ensureBucketExists(): Promise<void> {
    await this.fetchImpl(`${this.baseUrl}/storage/v1/bucket`, {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        id: this.bucket,
        name: this.bucket,
        public: false,
      }),
    }).catch(() => {
      // ignore; upload retry will surface any real error
    });
  }

  async save(bucketFolder: 'receipts' | 'proofs', buffer: Buffer, mimeType: string): Promise<StoredFile> {
    assertAllowedMimeType(mimeType);
    const ext = EXT_BY_MIME[mimeType] ?? '.bin';
    const key = `${bucketFolder}/${crypto.randomUUID()}${ext}`;
    const url = `${this.baseUrl}/storage/v1/object/${encodeURIComponent(this.bucket)}/${key}`;

    const upload = () =>
      this.fetchImpl(url, {
        method: 'POST',
        headers: this.authHeaders({
          'Content-Type': mimeType,
          'x-upsert': 'false',
        }),
        body: new Uint8Array(buffer),
      });

    let res = await upload();

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      if (detail.toLowerCase().includes('bucket not found')) {
        await this.ensureBucketExists();
        res = await upload();
      }
      if (!res.ok) {
        const finalDetail = detail || (await res.text().catch(() => ''));
        throw new AppError(
          502,
          'STORAGE_UPLOAD_FAILED',
          `Falha ao salvar arquivo no Supabase Storage (${res.status}): ${finalDetail.slice(0, 160)}`,
        );
      }
    }

    return {
      key,
      mimeType,
      sha256: computeSha256(buffer),
      sizeBytes: buffer.byteLength,
    };
  }

  async read(key: string): Promise<{ buffer: Buffer; mimeType: string }> {
    const safeKey = key.replace(/\\/g, '/');
    if (safeKey.includes('..')) {
      throw new AppError(400, 'INVALID_FILE_KEY', 'Caminho de arquivo inválido.');
    }

    const res = await this.fetchImpl(
      `${this.baseUrl}/storage/v1/object/authenticated/${encodeURIComponent(this.bucket)}/${safeKey}`,
      {
        method: 'GET',
        headers: this.authHeaders(),
      },
    );

    if (res.status === 404) {
      throw new AppError(404, 'FILE_NOT_FOUND', 'Arquivo não encontrado no storage.');
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new AppError(
        502,
        'STORAGE_READ_FAILED',
        `Não foi possível ler o arquivo no storage (${res.status}): ${detail.slice(0, 120)}`,
      );
    }

    const arrayBuf = await res.arrayBuffer();
    const mimeType = res.headers.get('content-type') || 'application/octet-stream';
    return { buffer: Buffer.from(arrayBuf), mimeType };
  }
}
