# Descomplica Rolês (Fase 2: IA Gemini + Antifraude) Implementation Plan

**Goal:** Integrar leitura de notas fiscais (RF12–RF14) e validação automatizada de comprovantes Pix com antifraude (RF17 / RNF04) via Google Gemini API (com fallback demo automático sem chave) e storage protegido por RBAC/ABAC.

**Spec:** [2026-12-06-descomplica-roles-fase2-design.md](file:///c:/Users/Lucas/Documents/Projetos/descomplica%20rolês/docs/superpowers/specs/2026-12-06-descomplica-roles-fase2-design.md)

## Tasks

1. **Task 1: Storage seguro + Env Gemini + `@fastify/multipart` + `packages/shared` (`receiptImageUrl`, `aiRawJson`)**
   - Atualizar `env.ts` (`GEMINI_API_KEY` opcional, `GEMINI_MODEL=gemini-2.5-flash`, `UPLOAD_DIR`), `packages/shared` (`createExpenseSchema`), `LocalDiskStorage`, registrar `@fastify/multipart` em `app.ts`.
2. **Task 2: `GeminiClient` + `ReceiptAI Module` (RF12–RF13) com TDD**
   - `gemini-client.ts` (chamada REST nativa com `responseMimeType: 'application/json'` + `responseSchema`, mais fallback demo determinístico).
   - `receipt-ai.service.ts` (validação matemática e warnings) + `receipt-ai.routes.ts` (`POST /api/groups/:id/receipts/scan`, `GET /api/groups/:id/expenses/:expenseId/receipt`).
   - Testes de integração em `receipt-ai.test.ts`.
3. **Task 3: `PaymentValidationAI Module` + Antifraude SHA-256 / E2E ID (RF17 / RNF04) com TDD**
   - `payment-validation.service.ts` (regras de cruzamento valor/favorecido/confiança >= 0.85) + rotas `POST /api/settlements/:id/proof` e `GET /api/settlements/:id/proof`.
   - Testes em `payment-validation-ai.test.ts`: auto-confirmação + auto-fechamento 100%, divergência -> `awaiting_collector_review`, bloqueio de reuso de arquivo (`409 DUPLICATE_PROOF_FILE`), bloqueio de reuso de `E2E ID` (`409 DUPLICATE_PIX_E2E_ID`), e isolamento de privacidade no download do comprovante (`403` para terceiro).
4. **Task 4: Frontend Scanner de Nota (3 etapas) + Comprovante Pix IA + Conferência do Cobrador**
   - `ReceiptScannerModal.tsx` (1. Captura câmera/galeria/PDF → 2. Revisão editável com destaque Âmbar + participantes → 3. Salvar despesa) + botão ativo na `ExpensesTab.tsx`.
   - Upload de comprovante e feedback IA na `SettlementsTab.tsx`, com botão "Ver comprovante" e dados extraídos pela IA na visão do cobrador.
   - Verificação completa: `npm.cmd test`, `npm.cmd run typecheck`, `npm.cmd run build`.
