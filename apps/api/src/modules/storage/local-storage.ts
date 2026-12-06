import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../../plugins/error-handler.js';

export const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

export interface StoredFile {
  key: string; // e.g. "receipts/uuid.jpg"
  mimeType: string;
  sha256: string;
  sizeBytes: number;
}

export interface StorageProvider {
  save(bucket: 'receipts' | 'proofs', buffer: Buffer, mimeType: string): Promise<StoredFile>;
  read(key: string): Promise<{ buffer: Buffer; mimeType: string }>;
}

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function assertAllowedMimeType(mimeType: string) {
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    throw new AppError(
      400,
      'UNSUPPORTED_FILE_TYPE',
      'Formato não suportado. Envie JPG, PNG, WEBP ou PDF.',
    );
  }
}

export class LocalDiskStorage implements StorageProvider {
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(process.cwd(), baseDir);
  }

  async save(bucket: 'receipts' | 'proofs', buffer: Buffer, mimeType: string): Promise<StoredFile> {
    assertAllowedMimeType(mimeType);
    const ext = EXT_BY_MIME[mimeType] ?? '.bin';
    const filename = `${crypto.randomUUID()}${ext}`;
    const dir = path.join(this.baseDir, bucket);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, filename), buffer);

    return {
      key: `${bucket}/${filename}`,
      mimeType,
      sha256: computeSha256(buffer),
      sizeBytes: buffer.byteLength,
    };
  }

  async read(key: string): Promise<{ buffer: Buffer; mimeType: string }> {
    const safeNormalized = key.replace(/\\/g, '/');
    if (safeNormalized.includes('..')) {
      throw new AppError(400, 'INVALID_FILE_KEY', 'Caminho de arquivo inválido.');
    }
    const fullPath = path.join(this.baseDir, safeNormalized);
    const buffer = await fs.readFile(fullPath).catch(() => {
      throw new AppError(404, 'FILE_NOT_FOUND', 'Arquivo não encontrado.');
    });

    const ext = path.extname(fullPath).toLowerCase();
    const mimeType =
      ext === '.png'
        ? 'image/png'
        : ext === '.webp'
          ? 'image/webp'
          : ext === '.pdf'
            ? 'application/pdf'
            : 'image/jpeg';

    return { buffer, mimeType };
  }
}
