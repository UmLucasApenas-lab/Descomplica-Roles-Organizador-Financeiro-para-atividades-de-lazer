# Especificação Técnica — Descomplica Rolês (Fase 2: IA Gemini, Comprovantes e Antifraude)

**Data:** 2026-12-06  
**Status:** Aprovado  
**Pré-requisito:** Fase 1 (Núcleo Funcional) concluída

---

## 1. Escopo da Fase 2

1. **RF12 — Upload e Captura de Nota Fiscal:** foto pela câmera do celular (`capture="environment"`), imagem da galeria (`JPEG`, `PNG`, `WEBP`) ou `PDF` (limite 10 MB).
2. **RF13 — Extração Estruturada via Gemini API (`ReceiptAI Module`):** envio ao backend, que aciona `gemini-2.5-flash` com Structured Outputs em JSON (ou modo demonstração automático quando `GEMINI_API_KEY` não estiver no `.env`), validando soma dos itens vs. total da nota.
3. **RF14 — Revisão Interativa Pós-IA:** tela editável em 3 etapas curtas (1. Foto/PDF → 2. Revisar Itens com destaque Âmbar para baixa confiança + checkboxes de participantes → 3. Confirmar e Salvar) com `aria-live="polite"`.
4. **RF17 & RNF04 — Validação Automatizada de Comprovante Pix + Antifraude (`PaymentValidationAI Module`):**
   - Hash `SHA-256` do arquivo (`proof_file_hash`) bloqueando reuso do mesmo arquivo (`409 DUPLICATE_PROOF_FILE`).
   - Extração estruturada via Gemini API (`amountCents`, `receiverName`, `receiverPixKey`, `transactionDateTime`, `paymentStatus`, `pixE2eId`, `confidenceScore`).
   - Verificação de unicidade de `pix_e2e_id` (`409 DUPLICATE_PIX_E2E_ID`).
   - Aprovação automática (`confirmed`, `validatedBy: 'ai'`) quando `paymentStatus === 'completed'`, valor exato, favorecido compatível e `confidenceScore >= 0.85` — disparando fechamento automático em 100% (RF19) na mesma transação ACID; caso contrário encaminha para `awaiting_collector_review`.
5. **Storage Seguro com RBAC/ABAC (`StorageProvider` + `LocalDiskStorage`):** arquivos salvos em `./uploads/receipts` e `./uploads/proofs`, servidos exclusivamente por endpoints autenticados com verificação de permissão (membro do grupo para notas; apenas devedor ou cobrador do par para comprovantes Pix).

## 2. Endpoints Adicionados

- `POST /api/groups/:id/receipts/scan` — multipart (`file`), retorna `{ receiptImageUrl, extracted, warnings, aiMode }`.
- `GET /api/groups/:id/expenses/:expenseId/receipt` — retorna o arquivo da nota fiscal (somente membros do rolê).
- `POST /api/settlements/:id/proof` — multipart (`file`), executa antifraude + IA, retorna `{ settlement, groupStatus, aiDecision, aiMode }`.
- `GET /api/settlements/:id/proof` — retorna o arquivo do comprovante Pix (exclusivo `from_user_id` ou `to_user_id`).
- `POST /api/groups/:id/expenses` (atualizado) — aceita `receiptImageUrl` e `aiRawJson` opcionais.
