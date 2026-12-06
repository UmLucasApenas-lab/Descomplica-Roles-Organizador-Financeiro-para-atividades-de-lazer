import { describe, it, expect, vi } from 'vitest';
import { SupabaseStorage } from '../supabase-storage.js';

describe('SupabaseStorage', () => {
  it('uploads and reads private objects via Supabase Storage REST API', async () => {
    const mockFetch = vi.fn<typeof fetch>();
    mockFetch.mockResolvedValueOnce(new Response(JSON.stringify({ Key: 'ok' }), { status: 200 }));
    mockFetch.mockResolvedValueOnce(
      new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      }),
    );

    const storage = new SupabaseStorage({
      supabaseUrl: 'https://demo.supabase.co',
      serviceRoleKey: 'service-key',
      bucket: 'descomplica-files',
      fetchImpl: mockFetch,
    });

    const stored = await storage.save('receipts', Buffer.from([1, 2, 3, 4]), 'image/png');
    expect(stored.key).toMatch(/^receipts\/.+\.png$/);
    expect(stored.sha256).toHaveLength(64);
    expect(mockFetch).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('https://demo.supabase.co/storage/v1/object/descomplica-files/receipts/'),
      expect.objectContaining({ method: 'POST' }),
    );

    const loaded = await storage.read(stored.key);
    expect(loaded.mimeType).toBe('image/png');
    expect(loaded.buffer.equals(Buffer.from([1, 2, 3, 4]))).toBe(true);
  });
});
