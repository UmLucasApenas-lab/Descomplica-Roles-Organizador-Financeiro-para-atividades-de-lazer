import crypto from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../../plugins/error-handler.js';

export const extractedReceiptItemSchema = z.object({
  name: z.string().min(1),
  quantity: z.coerce.number().positive().default(1),
  unitPriceCents: z.coerce.number().transform((v) => Math.max(0, Math.round(v))),
  totalCents: z.coerce.number().transform((v) => Math.max(1, Math.round(v))),
  lowConfidence: z.boolean().optional().default(false),
});

export const extractedReceiptSchema = z.object({
  establishment: z.string().default(''),
  items: z.array(extractedReceiptItemSchema).min(1),
  subtotalCents: z.coerce.number().transform((v) => Math.max(0, Math.round(v))),
  serviceFeeCents: z.coerce.number().transform((v) => Math.max(0, Math.round(v))).default(0),
  discountCents: z.coerce.number().transform((v) => Math.max(0, Math.round(v))).default(0),
  totalCents: z.coerce.number().transform((v) => Math.max(1, Math.round(v))),
});

export type ExtractedReceipt = z.infer<typeof extractedReceiptSchema>;

export const extractedPixProofSchema = z.object({
  amountCents: z.number().int().nonnegative(),
  receiverName: z.string().default(''),
  receiverPixKey: z.string().default(''),
  transactionDateTime: z.string().default(''),
  paymentStatus: z.enum(['completed', 'pending', 'failed', 'unknown']).default('unknown'),
  pixE2eId: z.string().nullable().default(null),
  confidenceScore: z.number().min(0).max(1),
});

export type ExtractedPixProof = z.infer<typeof extractedPixProofSchema>;

export interface AiProvider {
  readonly mode: 'gemini' | 'groq' | 'demo';
  extractReceipt(buffer: Buffer, mimeType: string): Promise<ExtractedReceipt>;
  validatePixProof(
    buffer: Buffer,
    mimeType: string,
    expected: { amountCents: number; receiverName: string; receiverPixKey: string },
  ): Promise<ExtractedPixProof>;
}

const RECEIPT_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    establishment: { type: 'STRING' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          quantity: { type: 'NUMBER' },
          unitPriceCents: { type: 'INTEGER' },
          totalCents: { type: 'INTEGER' },
          lowConfidence: { type: 'BOOLEAN' },
        },
        required: ['name', 'quantity', 'unitPriceCents', 'totalCents'],
      },
    },
    subtotalCents: { type: 'INTEGER' },
    serviceFeeCents: { type: 'INTEGER' },
    discountCents: { type: 'INTEGER' },
    totalCents: { type: 'INTEGER' },
  },
  required: ['establishment', 'items', 'subtotalCents', 'serviceFeeCents', 'discountCents', 'totalCents'],
};

const PIX_PROOF_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    amountCents: { type: 'INTEGER' },
    receiverName: { type: 'STRING' },
    receiverPixKey: { type: 'STRING' },
    transactionDateTime: { type: 'STRING' },
    paymentStatus: { type: 'STRING', enum: ['completed', 'pending', 'failed', 'unknown'] },
    pixE2eId: { type: 'STRING', nullable: true },
    confidenceScore: { type: 'NUMBER' },
  },
  required: ['amountCents', 'receiverName', 'paymentStatus', 'confidenceScore'],
};

export class GeminiAiProvider implements AiProvider {
  readonly mode = 'gemini' as const;

  constructor(
    private readonly apiKey: string,
    private readonly model: string = 'gemini-2.5-flash',
  ) {}

  private async callGemini<T>(
    prompt: string,
    buffer: Buffer,
    mimeType: string,
    responseSchema: unknown,
    parser: z.ZodType<T, z.ZodTypeDef, unknown>,
  ): Promise<T> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inline_data: {
                  mime_type: mimeType,
                  data: buffer.toString('base64'),
                },
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema,
          temperature: 0.1,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let shortMsg = errText.slice(0, 180);
      try {
        const parsedErr = JSON.parse(errText) as { error?: { message?: string } };
        if (parsedErr?.error?.message) shortMsg = parsedErr.error.message;
      } catch {
        // keep raw snippet
      }
      throw new AppError(
        502,
        'GEMINI_API_ERROR',
        `Erro na Gemini API (${res.status}): ${shortMsg}`,
      );
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      throw new AppError(502, 'GEMINI_EMPTY_RESPONSE', 'A Gemini API não retornou texto legível para esta imagem.');
    }
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    try {
      return parser.parse(JSON.parse(cleaned));
    } catch (err) {
      throw new AppError(
        422,
        'GEMINI_PARSE_ERROR',
        'Não foi possível estruturar os itens desta nota. Tente uma foto mais nítida ou lance manualmente.',
      );
    }
  }

  async extractReceipt(buffer: Buffer, mimeType: string): Promise<ExtractedReceipt> {
    const prompt =
      'Você é um extrator preciso de cupons fiscais brasileiros (NFC-e / NF-e / conta de bar/restaurante). ' +
      'Extraia o estabelecimento, todos os itens consumidos com quantidade, valor unitário e valor total EM CENTAVOS INTEIROS (ex: R$ 12,50 = 1250), ' +
      'além de subtotalCents, serviceFeeCents (ex: 10% ou couvert), discountCents e totalCents. ' +
      'Marque lowConfidence=true apenas nos itens com texto borrado ou leitura duvidosa.';

    return this.callGemini(prompt, buffer, mimeType, RECEIPT_RESPONSE_SCHEMA, extractedReceiptSchema);
  }

  async validatePixProof(
    buffer: Buffer,
    mimeType: string,
  ): Promise<ExtractedPixProof> {
    const prompt =
      'Você é um auditor de comprovantes de transferência Pix brasileiros. ' +
      'Extraia o valor transferido em centavos inteiros (amountCents), nome do favorecido/recebedor (receiverName), ' +
      'chave Pix do recebedor se visível (receiverPixKey), data/hora (transactionDateTime), ' +
      'status do pagamento (completed, pending, failed ou unknown), o código identificador E2E do Pix (pixE2eId, ex: E12345678...) ' +
      'e um score de confiança de legibilidade e autenticidade entre 0.0 e 1.0 (confidenceScore).';

    return this.callGemini(prompt, buffer, mimeType, PIX_PROOF_RESPONSE_SCHEMA, extractedPixProofSchema);
  }
}

export class GroqAiProvider implements AiProvider {
  readonly mode = 'groq' as const;

  constructor(
    private readonly apiKey: string,
    private readonly model: string = 'meta-llama/llama-4-scout-17b-16e-instruct',
  ) {}

  private async callGroq<T>(
    prompt: string,
    buffer: Buffer,
    mimeType: string,
    parser: z.ZodType<T, z.ZodTypeDef, unknown>,
  ): Promise<T> {
    if (!mimeType.startsWith('image/')) {
      throw new AppError(
        422,
        'GROQ_IMAGE_ONLY',
        'Para leitura gratuita via Groq, envie uma foto ou print (JPG, PNG ou WEBP) da nota ou comprovante.',
      );
    }

    const dataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`;
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: this.model,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let shortMsg = errText.slice(0, 180);
      try {
        const parsedErr = JSON.parse(errText) as { error?: { message?: string } };
        if (parsedErr?.error?.message) shortMsg = parsedErr.error.message;
      } catch {
        // keep snippet
      }
      throw new AppError(502, 'GROQ_API_ERROR', `Erro na Groq API (${res.status}): ${shortMsg}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawText = data.choices?.[0]?.message?.content;
    if (!rawText) {
      throw new AppError(502, 'GROQ_EMPTY_RESPONSE', 'A IA não retornou dados legíveis para esta imagem.');
    }

    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    try {
      return parser.parse(JSON.parse(cleaned));
    } catch {
      throw new AppError(
        422,
        'GROQ_PARSE_ERROR',
        'Não foi possível estruturar os itens desta imagem. Tente uma foto mais nítida ou lance manualmente.',
      );
    }
  }

  async extractReceipt(buffer: Buffer, mimeType: string): Promise<ExtractedReceipt> {
    const prompt =
      'Você é um extrator preciso de cupons fiscais brasileiros (NFC-e / NF-e / conta de bar/restaurante). ' +
      'Retorne APENAS um objeto JSON válido com este formato exato (valores monetários SEMPRE em centavos inteiros, ex: R$ 12,50 = 1250): ' +
      '{"establishment": string, "items": [{"name": string, "quantity": number, "unitPriceCents": integer, "totalCents": integer, "lowConfidence": boolean}], "subtotalCents": integer, "serviceFeeCents": integer, "discountCents": integer, "totalCents": integer}. ' +
      'Marque lowConfidence=true apenas nos itens com leitura duvidosa.';

    return this.callGroq(prompt, buffer, mimeType, extractedReceiptSchema);
  }

  async validatePixProof(buffer: Buffer, mimeType: string): Promise<ExtractedPixProof> {
    const prompt =
      'Você é um auditor de comprovantes de transferência Pix brasileiros. ' +
      'Retorne APENAS um objeto JSON válido com este formato exato (amountCents em centavos inteiros): ' +
      '{"amountCents": integer, "receiverName": string, "receiverPixKey": string, "transactionDateTime": string, "paymentStatus": "completed"|"pending"|"failed"|"unknown", "pixE2eId": string|null, "confidenceScore": number entre 0 e 1}.';

    return this.callGroq(prompt, buffer, mimeType, extractedPixProofSchema);
  }
}

export class DemoAiProvider implements AiProvider {
  readonly mode = 'demo' as const;

  async extractReceipt(_buffer: Buffer, _mimeType: string): Promise<ExtractedReceipt> {
    return {
      establishment: 'Empório & Churrasco (Modo Demo IA)',
      items: [
        { name: 'Picanha Bovina (kg)', quantity: 1.5, unitPriceCents: 6000, totalCents: 9000, lowConfidence: false },
        { name: 'Refrigerante 2L', quantity: 2, unitPriceCents: 1000, totalCents: 2000, lowConfidence: false },
        { name: 'Carvão + Gelo', quantity: 1, unitPriceCents: 2500, totalCents: 2500, lowConfidence: true },
      ],
      subtotalCents: 13500,
      serviceFeeCents: 1350,
      discountCents: 0,
      totalCents: 14850,
    };
  }

  async validatePixProof(
    buffer: Buffer,
    _mimeType: string,
    expected: { amountCents: number; receiverName: string; receiverPixKey: string },
  ): Promise<ExtractedPixProof> {
    const hashPrefix = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 12).toUpperCase();
    return {
      amountCents: expected.amountCents,
      receiverName: expected.receiverName,
      receiverPixKey: expected.receiverPixKey,
      transactionDateTime: new Date().toISOString(),
      paymentStatus: 'completed',
      pixE2eId: `E20261206DEMO${hashPrefix}`,
      confidenceScore: 0.96,
    };
  }
}

export function createAiProvider(opts?: {
  groqApiKey?: string;
  groqModel?: string;
  geminiApiKey?: string;
  geminiModel?: string;
}): AiProvider {
  if (opts?.groqApiKey && opts.groqApiKey.trim().length > 0) {
    return new GroqAiProvider(opts.groqApiKey.trim(), opts.groqModel);
  }
  if (opts?.geminiApiKey && opts.geminiApiKey.trim().length > 0) {
    return new GeminiAiProvider(opts.geminiApiKey.trim(), opts.geminiModel);
  }
  return new DemoAiProvider();
}
