# Descomplica Rolês (Fase 1: Núcleo Funcional) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir o núcleo funcional completo do Web App / PWA **Descomplica Rolês** (Auth, Chaves Pix + BR Code, Grupos/Rolês com múltiplos cobradores, Múltiplas Despesas com 3 modos de rateio em centavos, Motor de Acertos com privacidade estrita e fechamento automático em 100%, API OpenAPI e UI Mobile-First WCAG 2.1 AA).

**Architecture:** Monorepo TypeScript via `npm workspaces` com `packages/shared` (schemas Zod, validadores Pix, formatação de centavos e gerador BR Code), `apps/api` (Fastify + `fastify-type-provider-zod` + Swagger/OpenAPI + Drizzle ORM sobre PostgreSQL em nuvem, com PGlite nos testes de integração) e `apps/web` (React + Vite + Tailwind CSS + Radix UI + TanStack Query + `vite-plugin-pwa`). Motores financeiros (`SplitEngine`, `SettlementEngine`) são serviços puros sem I/O operando exclusivamente em centavos inteiros.

**Tech Stack:** Node.js 24, TypeScript 5, npm workspaces, Fastify 5, Drizzle ORM, PostgreSQL (`pg`), PGlite (testes), Zod, Vitest, React 19, Vite, Tailwind CSS, Radix UI, TanStack Query, `lucide-react`, `qrcode.react`, `vite-plugin-pwa`.

**Spec:** [docs/superpowers/specs/2026-12-06-descomplica-roles-fase1-design.md](file:///c:/Users/Lucas/Documents/Projetos/descomplica%20rolês/docs/superpowers/specs/2026-12-06-descomplica-roles-fase1-design.md)

## Global Constraints

- **Shell Windows:** usar `npm.cmd` (não `npm` via `.ps1`) em comandos de terminal neste ambiente PowerShell.
- **Precisão Financeira (RNF01):** todos os valores monetários são `INTEGER` em centavos; proibido usar float em cálculos de rateio ou saldo.
- **Privacidade Estrita (RF18/RNF04):** toda leitura de `settlements` voltada ao usuário final aplica `WHERE (from_user_id = currentUser.id OR to_user_id = currentUser.id)`.
- **Fechamento Condicionado (RF19):** `groups.status` só muda para `closed` quando 0 `settlements` do grupo tiverem `status !== 'confirmed'`.
- **Acessibilidade e Paleta (RNF03 / Seção 8):** tokens exatos Light/Dark da spec (`#0F766E`/`#2DD4BF`, `#5B21B6`/`#A78BFA`, `#15803D`/`#4ADE80`, `#C2410C`/`#FB923C`, `#B91C1C`/`#F87171`, `#B45309`/`#FBBF24`, `#F8FAFC`/`#0F172A`, `#FFFFFF`/`#1E293B`), `tabular-nums` em todos os valores monetários, redundância `+`/ícone (a receber) e `-`/ícone (a pagar), alvos ≥ 44×44px (48×48px em ações mobile).
- **Schema Fase 2 preparado:** criar todas as 10 tabelas da spec desde a Fase 1 com colunas de IA (`receipt_image_url`, `ai_raw_json`, `proof_url`, `proof_file_hash`, `pix_e2e_id`, `ai_confidence_score`, `ai_extracted_json`) como `nullable`.

## Review Focus

1. **Soma de `expense_payers` divergente de `total_cents`:** se a soma dos pagadores não bater exatamente `subtotal_cents + service_fee_cents - discount_cents`, a API deve rejeitar com `422` antes de gravar (testado na Task 6).
2. **Desconto maior que subtotal em `by_item` ou `custom_fixed` com soma fixa acima do total:** o `SplitEngine` deve lançar erro de validação determinístico sem gerar valores negativos (testado na Task 2).
3. **Rolê sem dívidas (saldos já zerados) ao transitar `open -> settling`:** se todos os saldos líquidos forem `0`, o grupo deve encerrar direto para `closed` sem criar `settlements` com `amount_cents = 0` (testado na Task 5).
4. **Rejeição e reenvio de pagamento (`rejected -> awaiting_collector_review -> confirmed`):** o devedor precisa conseguir remarcar como pago após rejeição do cobrador, limpando `rejection_reason` até a confirmação final fechar o rolê (testado na Task 7).
5. **Caracteres acentuados e nomes longos no gerador BR Code Pix:** nomes como `"João Antônio Conceição da Silva"` devem ser normalizados (sem acentos, maiúsculas, truncados em 25 chars) com CRC16-CCITT válido (testado na Task 1).

---

### Task 1: Monorepo Setup e `packages/shared` (Contratos Zod, Pix, Centavos e BR Code)

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `.gitignore`, `.env.example`
- Create: `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/vitest.config.ts`
- Create: `packages/shared/src/money.ts`, `packages/shared/src/pix.ts`, `packages/shared/src/brcode.ts`, `packages/shared/src/schemas.ts`, `packages/shared/src/index.ts`
- Test: `packages/shared/src/__tests__/shared.test.ts`

**Interfaces:**
- Produces:
  - `formatCents(cents: number): string` (ex.: `1250 -> "R$ 12,50"`)
  - `validatePixKey(type: PixKeyType, key: string): boolean`
  - `generateBrCode(params: { pixKey: string; holderName: string; city?: string; amountCents: number; txId?: string }): string`
  - Schemas Zod: `registerSchema`, `loginSchema`, `updateProfileSchema`, `createPixKeySchema`, `updatePixKeySchema`, `createGroupSchema`, `joinGroupSchema`, `updateGroupSchema`, `createExpenseSchema`, `rejectSettlementSchema`, e tipos inferidos (`PixKeyType`, `SplitType`, `GroupStatus`, `SettlementStatus`, `AccessibilityPrefs`).

- [ ] **Step 1: Criar configuração do monorepo e `packages/shared`**
  Criar root `package.json` com `"workspaces": ["packages/*", "apps/*"]` e scripts `dev:api`, `dev:web`, `test`, `typecheck`, `build`; `.gitignore` (ignorando `node_modules`, `dist`, `.env`, `.vite`, `coverage`); `.env.example` (com `DATABASE_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `PORT=3333`, `CORS_ORIGIN=http://localhost:5173`); `tsconfig.base.json`; `packages/shared/package.json` (dependências: `zod`; devDependencies: `typescript`, `vitest`). Instalar dependências com `npm.cmd install`.

- [ ] **Step 2: Escrever testes que falham em `packages/shared/src/__tests__/shared.test.ts`**
  ```ts
  import { describe, it, expect } from 'vitest';
  import { formatCents, validatePixKey, generateBrCode } from '../index.js';

  describe('shared utilities', () => {
    it('formats integer cents to BRL', () => {
      expect(formatCents(0)).toBe('R$\u00a00,00');
      expect(formatCents(1250)).toBe('R$\u00a012,50');
    });

    it('validates Pix keys by type', () => {
      expect(validatePixKey('cpf', '12345678901')).toBe(true);
      expect(validatePixKey('cpf', '123')).toBe(false);
      expect(validatePixKey('email', 'ana@exemplo.com')).toBe(true);
      expect(validatePixKey('phone', '+5511999998888')).toBe(true);
      expect(validatePixKey('random', '550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    });

    it('generates valid EMV BR Code with normalized holder name and CRC16', () => {
      const code = generateBrCode({
        pixKey: 'ana@exemplo.com',
        holderName: 'João Antônio Conceição da Silva',
        amountCents: 3550,
      });
      expect(code.startsWith('000201')).toBe(true);
      expect(code).toContain('BR.GOV.BCB.PIX');
      expect(code).toContain('540535.50');
      expect(code).toContain('JOAO ANTONIO CONCEICAO DA');
      expect(code).toMatch(/6304[0-9A-F]{4}$/);
    });
  });
  ```

- [ ] **Step 3: Rodar teste e confirmar falha**
  Run: `npm.cmd test -w @descomplica/shared`
  Expected: FAIL (módulos ainda não implementados).

- [ ] **Step 4: Implementar `money.ts`, `pix.ts`, `brcode.ts`, `schemas.ts` e `index.ts`**
  - `money.ts`: `formatCents(cents)` usando `Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })`.
  - `pix.ts`: `validatePixKey(type, key)` validando `cpf` (11 dígitos), `cnpj` (14 dígitos), `email` (regex RFC simples), `phone` (`^\+55\d{10,11}$`), `random` (UUID v4).
  - `brcode.ts`: `generateBrCode(...)` montando campos TLV EMV QRCPS (`00`, `26` com `00=BR.GOV.BCB.PIX` e `01=pixKey`, `52=0000`, `53=986`, `54=valor`, `58=BR`, `59=nome normalizado NFD sem acentos <=25 chars`, `60=cidade <=15 chars`, `62` com `05=txId`, `6304` + CRC16-CCITT polinômio `0x1021` init `0xFFFF`).
  - `schemas.ts`: schemas Zod exatos para todos os payloads da API da spec.

- [ ] **Step 5: Rodar testes e confirmar passagem**
  Run: `npm.cmd test -w @descomplica/shared`
  Expected: PASS (todos os testes verdes).

- [ ] **Step 6: Commit**
  `git add package.json tsconfig.base.json .gitignore .env.example packages/shared package-lock.json`
  `git commit -m "feat: configura monorepo e pacote shared com validadores Pix e BR Code"`

---

### Task 2: Motores de Domínio Puros (`SplitEngine` e `SettlementEngine`)

**Files:**
- Create: `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/vitest.config.ts`
- Create: `apps/api/src/modules/split-engine/split-engine.ts`
- Create: `apps/api/src/modules/settlement-engine/settlement-engine.ts`
- Test: `apps/api/src/modules/split-engine/__tests__/split-engine.test.ts`
- Test: `apps/api/src/modules/settlement-engine/__tests__/settlement-engine.test.ts`

**Interfaces:**
- Consumes: `@descomplica/shared` (`SplitType`)
- Produces:
  - `calculateSplits(input: SplitInput): SplitResult[]` (`{ userId: string; amountOwedCents: number; isCustomFixed: boolean }[]`)
  - `SplitValidationError extends Error`
  - `calculateSettlements(input: SettlementInput): PlannedTransfer[]` (`{ fromUserId: string; toUserId: string; amountCents: number; receiverPixKeyId: string | null }[]`)

- [ ] **Step 1: Criar `apps/api/package.json` com dependências da API e testes**
  Dependências: `fastify`, `fastify-type-provider-zod`, `@fastify/swagger`, `@fastify/swagger-ui`, `@fastify/jwt`, `@fastify/cookie`, `@fastify/cors`, `drizzle-orm`, `pg`, `bcryptjs`, `zod`, `@descomplica/shared`.
  DevDependencies: `typescript`, `tsx`, `vitest`, `drizzle-kit`, `@types/pg`, `@types/bcryptjs`, `@electric-sql/pglite`. Instalar com `npm.cmd install`.

- [ ] **Step 2: Escrever testes que falham para `SplitEngine` e `SettlementEngine`**
  Em `split-engine.test.ts`:
  - `equal`: R$ 100,00 (`10000`) entre 3 usuários (`u1`, `u2`, `u3`) -> `[3334, 3333, 3333]` (soma `10000`, determinístico por `userId`).
  - `custom_fixed`: R$ 100,00 entre 3 usuários com `u3` fixo em `2000` -> `u1: 4000, u2: 4000, u3: 2000`.
  - `custom_fixed` inválido: soma fixa `> total` ou todos fixos com soma `!== total` -> lança `SplitValidationError`.
  - `by_item`: 2 itens (`Picanha 9000` dividida por `u1,u2,u3`; `Refrigerante 1000` dividida por `u1,u2`), `serviceFeeCents: 1000` (10%), `discountCents: 0`, `totalCents: 11000` -> soma exata `11000` com taxa proporcional via Hamilton.
  - `by_item` inválido: `discountCents > subtotalCents` ou item sem consumidores -> lança `SplitValidationError`.

  Em `settlement-engine.test.ts`:
  - Múltiplas despesas e múltiplos cobradores: A pagou `10000` (chave `kA`), B pagou `5000` (chave `kB`), splits `[5000, 5000, 5000]` -> apenas 1 transferência: C paga `5000` para A com `receiverPixKeyId: 'kA'`.
  - Saldos já zerados -> retorna `[]`.
  - Dois credores (A +6000, B +4000) e dois devedores (C -7000, D -3000) -> 3 transferências somando `10000`, saldos líquidos zerados, cada credor recebe com sua respectiva chave Pix.

- [ ] **Step 3: Rodar testes e confirmar falha**
  Run: `npm.cmd test -w @descomplica/api`
  Expected: FAIL.

- [ ] **Step 4: Implementar `split-engine.ts` e `settlement-engine.ts`**
  - `split-engine.ts`: implementar `distributeProportionally(totalCents, weightsByUser)` (método de Hamilton / maior resto com desempate por `userId` ascendente) e usá-lo nos 3 modos (`equal`, `custom_fixed`, `by_item`), garantindo `sum === totalCents` e nenhum valor negativo.
  - `settlement-engine.ts`: consolidar `paid - owed` por usuário, ordenar credores e devedores por valor decrescente (desempate por `userId`), emparelhar greedy e resolver `receiverPixKeyId` (chave mais recente vinculada pelo credor nas despesas ou `primaryPixKeyByUser[toUserId] ?? null`).

- [ ] **Step 5: Rodar testes e confirmar passagem**
  Run: `npm.cmd test -w @descomplica/api`
  Expected: PASS.

- [ ] **Step 6: Commit**
  `git add apps/api package-lock.json`
  `git commit -m "feat(api): implementa SplitEngine e SettlementEngine puros em centavos"`

---

### Task 3: Schema PostgreSQL (10 Tabelas), Drizzle e Core Fastify (Swagger + JWT + Error Handler)

**Files:**
- Create: `apps/api/drizzle.config.ts`
- Create: `apps/api/src/config/env.ts`
- Create: `apps/api/src/db/schema.ts`, `apps/api/src/db/index.ts`, `apps/api/src/db/test-db.ts`
- Create: `apps/api/src/plugins/error-handler.ts`, `apps/api/src/plugins/auth.ts`
- Create: `apps/api/src/app.ts`, `apps/api/src/server.ts`
- Test: `apps/api/src/__tests__/app.test.ts`

**Interfaces:**
- Produces:
  - `schema` (todas as 10 tabelas da spec + enums PostgreSQL)
  - `DbClient` (compatível com `node-postgres` e `pglite`)
  - `AppError(statusCode: number, code: string, message: string, details?: unknown)`
  - `buildApp(opts: { db: DbClient; env?: Partial<Env> }): Promise<FastifyInstance>`
  - `createTestDb(): Promise<{ db: DbClient; close: () => Promise<void> }>` (aplica o DDL das 10 tabelas no PGlite em memória)

- [ ] **Step 1: Criar `env.ts`, `schema.ts`, `db/index.ts`, `db/test-db.ts` e `drizzle.config.ts`**
  Definir exatamente as 10 tabelas da Seção 3 da spec (`users`, `user_pix_keys`, `groups`, `group_members`, `expenses`, `expense_payers`, `expense_items`, `item_consumers`, `expense_splits`, `settlements`) com os tipos `uuid`, `varchar`, `text`, `integer`, `boolean`, `numeric`, `date`, `timestamp`, `jsonb` e enums `pix_key_type`, `group_status`, `group_member_role`, `split_type`, `settlement_status`, `settlement_validator`. Em `db/index.ts`, suportar SSL automático quando `DATABASE_URL` apontar para Supabase/Neon.

- [ ] **Step 2: Criar `error-handler.ts`, `auth.ts`, `app.ts` e `server.ts`**
  - `app.ts`: registrar `fastify-type-provider-zod`, `@fastify/cors` (`credentials: true`), `@fastify/cookie`, `@fastify/jwt`, `@fastify/swagger` + `@fastify/swagger-ui` em `/docs`, rota `GET /api/health`, e `error-handler` retornando `{ error: { code, message, details? } }`.
  - `auth.ts`: decorator `app.authenticate` validando `Authorization: Bearer <token>` e populando `request.user = { id, email, name }`.

- [ ] **Step 3: Escrever teste de fumaça em `apps/api/src/__tests__/app.test.ts`**
  Testar `GET /api/health` -> `200 { status: 'ok' }` e `GET /docs/json` -> `200` com `openapi: '3.0.3'` (ou `3.1.0`), rodando sobre `createTestDb()`.

- [ ] **Step 4: Rodar testes e confirmar passagem**
  Run: `npm.cmd test -w @descomplica/api`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git add apps/api`
  `git commit -m "feat(api): adiciona schema Drizzle de 10 tabelas, Fastify core e Swagger"`

---

### Task 4: Módulo Auth, Perfil e Chaves Pix (`modules/auth`, `modules/pix`)

**Files:**
- Create: `apps/api/src/modules/auth/auth.routes.ts`
- Create: `apps/api/src/modules/pix/pix.routes.ts`
- Modify: `apps/api/src/app.ts` (registrar rotas)
- Test: `apps/api/src/modules/auth/__tests__/auth-pix.test.ts`

**Interfaces:**
- Consumes: `schema.users`, `schema.userPixKeys`, `@descomplica/shared` (`registerSchema`, `loginSchema`, `updateProfileSchema`, `createPixKeySchema`, `updatePixKeySchema`, `validatePixKey`)
- Produces: rotas REST `/api/auth/*`, `/api/users/me`, `/api/pix-keys/*` documentadas no Swagger.

- [ ] **Step 1: Escrever testes de integração em `auth-pix.test.ts`**
  - Registro (`201`) retorna `{ user, accessToken }` e seta cookie `refreshToken`; e-mail duplicado retorna `409`.
  - Login com senha errada retorna `401`; login correto retorna `200` + cookie; `POST /api/auth/refresh` emite novo `accessToken`.
  - `PATCH /api/users/me` atualiza `name` e `accessibilityPrefs` (`{ theme: 'dark', highContrast: true, fontSize: 'large' }`).
  - `POST /api/pix-keys` cria primeira chave como `isPrimary: true`; segunda chave com `isPrimary: true` desmarca a primeira atomicamente; chave com formato inválido retorna `422`; `DELETE /api/pix-keys/:id` remove chave do próprio usuário e retorna `404` para chave de outro usuário.

- [ ] **Step 2: Rodar teste e confirmar falha**
  Run: `npm.cmd test -w @descomplica/api -- auth-pix`
  Expected: FAIL (`404` nas rotas).

- [ ] **Step 3: Implementar `auth.routes.ts`, `pix.routes.ts` e registrar em `app.ts`**
  Usar `bcryptjs` (rounds 10), transação ACID na alternância de `is_primary`, e soft delete em `DELETE /api/users/me` quando o usuário tiver registros em `group_members`/`expense_payers`/`settlements`.

- [ ] **Step 4: Rodar testes e confirmar passagem**
  Run: `npm.cmd test -w @descomplica/api`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git add apps/api`
  `git commit -m "feat(api): implementa autenticacao JWT, perfil acessivel e CRUD de chaves Pix"`

---

### Task 5: Módulo Grupos (Rolês) e Membros (`modules/groups`)

**Files:**
- Create: `apps/api/src/modules/groups/invite-code.ts`
- Create: `apps/api/src/modules/groups/groups.routes.ts`
- Modify: `apps/api/src/app.ts`
- Test: `apps/api/src/modules/groups/__tests__/groups.test.ts`

**Interfaces:**
- Consumes: `schema.groups`, `schema.groupMembers`, `schema.expenses`, `schema.expensePayers`, `schema.expenseSplits`, `schema.settlements`, `calculateSettlements`
- Produces: rotas `/api/groups`, `/api/groups/join`, `/api/groups/:id`, `/api/groups/:id/invite-code/regenerate`, `/api/groups/:id/members/:memberId`, `/api/groups/:id/members/me`.

- [ ] **Step 1: Escrever testes de integração em `groups.test.ts`**
  - Criar rolê gera `inviteCode` (<= 12 chars), adiciona criador como `admin` e `isCollector: true`.
  - Outro usuário entra via `POST /api/groups/join` com `inviteCode` (case-insensitive) -> `200`; código inexistente -> `404`.
  - Admin promove outro membro a `isCollector: true` (suporte a múltiplos cobradores); não-admin recebe `403`.
  - Transição `open -> settling` em grupo sem despesas (saldos zerados) encerra direto para `closed` (Review Focus #3).
  - Tentativa manual de setar `status: 'closed'` quando há `settlement` pendente retorna `409`.
  - Saída voluntária (`DELETE /api/groups/:id/members/me`) retorna `204` se saldo zero e `409` se houver saldo pendente.

- [ ] **Step 2: Rodar teste e confirmar falha**
  Run: `npm.cmd test -w @descomplica/api -- groups`
  Expected: FAIL.

- [ ] **Step 3: Implementar `invite-code.ts`, `groups.routes.ts` e registrar em `app.ts`**
  Na transição `open -> settling`, executar transação ACID: carregar `expense_payers`, `expense_splits` e chaves Pix principais dos membros, chamar `calculateSettlements`, inserir em `settlements` (se vazio -> `closed`, senão -> `settling`). Em `settling -> open`, bloquear com `409` se existir qualquer `settlement` `confirmed`.

- [ ] **Step 4: Rodar testes e confirmar passagem**
  Run: `npm.cmd test -w @descomplica/api`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git add apps/api`
  `git commit -m "feat(api): implementa CRUD de roles, convites, multiplos cobradores e ciclo de vida"`

---

### Task 6: Módulo Despesas (`modules/expenses`)

**Files:**
- Create: `apps/api/src/modules/expenses/expenses.routes.ts`
- Modify: `apps/api/src/app.ts`
- Test: `apps/api/src/modules/expenses/__tests__/expenses.test.ts`

**Interfaces:**
- Consumes: `calculateSplits`, `SplitValidationError`, `schema.expenses`, `schema.expensePayers`, `schema.expenseItems`, `schema.itemConsumers`, `schema.expenseSplits`, `schema.groups`, `schema.groupMembers`
- Produces: rotas `/api/groups/:id/expenses` (`GET`, `POST`) e `/api/groups/:id/expenses/:expenseId` (`GET`, `PATCH`, `DELETE`).

- [ ] **Step 1: Escrever testes de integração em `expenses.test.ts`**
  - Criar despesa `equal` com 2 pagadores (múltiplos pagadores na mesma nota) -> grava `expenses`, `expense_payers` e `expense_splits` em transação ACID.
  - Criar despesa `custom_fixed` e `by_item` (com `items`, `consumerIds`, `serviceFeeCents`, `discountCents`) -> retorna detalhamento e `splits` corretos.
  - Soma de `payers[].amountPaidCents !== totalCents` -> retorna `422` (Review Focus #1).
  - Editar despesa (`PATCH`) recalcula `expense_splits` e atualiza itens; deletar (`DELETE`) remove despesa (cascade).
  - Criar/editar/deletar despesa quando `group.status !== 'open'` -> retorna `409`.

- [ ] **Step 2: Rodar teste e confirmar falha**
  Run: `npm.cmd test -w @descomplica/api -- expenses`
  Expected: FAIL.

- [ ] **Step 3: Implementar `expenses.routes.ts` e registrar em `app.ts`**
  Garantir que apenas membros do grupo acessem despesas; `PATCH`/`DELETE` apenas criador da despesa ou `admin` do grupo; toda gravação ocorre em `db.transaction(...)`.

- [ ] **Step 4: Rodar testes e confirmar passagem**
  Run: `npm.cmd test -w @descomplica/api`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git add apps/api`
  `git commit -m "feat(api): implementa CRUD de despesas com multiplos pagadores e rateio ACID"`

---

### Task 7: Módulo Acertos, Dashboard e Privacidade Estrita (`modules/settlements`)

**Files:**
- Create: `apps/api/src/modules/settlements/settlements.routes.ts`
- Modify: `apps/api/src/app.ts`
- Test: `apps/api/src/modules/settlements/__tests__/settlements-privacy.test.ts`

**Interfaces:**
- Consumes: `schema.settlements`, `schema.groups`, `schema.userPixKeys`, `generateBrCode`
- Produces:
  - `GET /api/dashboard`
  - `GET /api/groups/:id/settlements`
  - `POST /api/settlements/:id/mark-paid`
  - `DELETE /api/settlements/:id/mark-paid`
  - `POST /api/settlements/:id/confirm`
  - `POST /api/settlements/:id/reject`

- [ ] **Step 1: Escrever testes de integração e privacidade em `settlements-privacy.test.ts`**
  Cenário com 3 usuários (Ana cobradora, Bruno devedor, Carla devedora):
  - **Privacidade estrita (RF18):** `GET /api/groups/:id/settlements` autenticado como Bruno retorna apenas a dívida Bruno->Ana (com `pixKey` e `brCode` de Ana) e **não contém** o `userId` nem o valor de Carla; `GET /api/dashboard` de Bruno mostra apenas sua dívida; `GET /api/groups/:id/settlements` de Ana mostra ambos os recebíveis (`myReceivables`).
  - **Bloqueio de ação por terceiro:** Carla tentando chamar `mark-paid`, `confirm` ou `reject` no `settlement` de Bruno recebe `403`.
  - **Rejeição e reenvio (Review Focus #4):** Bruno chama `mark-paid` -> `awaiting_collector_review`; Ana chama `reject` com motivo -> `rejected`; Bruno chama `mark-paid` novamente -> `awaiting_collector_review` (`rejectionReason: null`).
  - **Fechamento condicionado a 100% (RF19):** Ana confirma Bruno (`confirmed`) -> grupo permanece `settling`; Ana confirma Carla (`confirmed`) -> grupo transita automaticamente para `closed` na mesma transação.

- [ ] **Step 2: Rodar teste e confirmar falha**
  Run: `npm.cmd test -w @descomplica/api -- settlements-privacy`
  Expected: FAIL.

- [ ] **Step 3: Implementar `settlements.routes.ts` e registrar em `app.ts`**
  Aplicar obrigatoriamente `or(eq(settlements.fromUserId, userId), eq(settlements.toUserId, userId))` em todas as queries de leitura de `settlements`. Enriquecer cada dívida com `brCode` gerado por `generateBrCode` quando o credor possuir chave Pix cadastrada.

- [ ] **Step 4: Rodar toda a suíte do backend e confirmar passagem**
  Run: `npm.cmd test -w @descomplica/api`
  Expected: PASS (todos os testes unitários e de integração verdes).

- [ ] **Step 5: Commit**
  `git add apps/api`
  `git commit -m "feat(api): implementa acertos Pix, dashboard pessoal, privacidade estrita e fechamento 100%"`

---

### Task 8: Frontend Shell, Design System Acessível (WCAG 2.1 AA) e Telas Auth / Pix / Preferências (`apps/web`)

**Files:**
- Create: `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/vite.config.ts`, `apps/web/index.html`
- Create: `apps/web/src/styles/tokens.css`, `apps/web/src/index.css`
- Create: `apps/web/src/lib/api.ts`, `apps/web/src/lib/auth-context.tsx`, `apps/web/src/lib/theme-context.tsx`, `apps/web/src/lib/toast-context.tsx`
- Create: `apps/web/src/components/ui/Button.tsx`, `Input.tsx`, `Card.tsx`, `Badge.tsx`, `Modal.tsx`, `ConfirmDialog.tsx`, `MoneyValue.tsx`
- Create: `apps/web/src/components/layout/AppShell.tsx`
- Create: `apps/web/src/features/auth/LoginPage.tsx`, `RegisterPage.tsx`
- Create: `apps/web/src/features/pix/PixKeysPage.tsx`
- Create: `apps/web/src/features/settings/ProfilePage.tsx`
- Create: `apps/web/src/App.tsx`, `apps/web/src/main.tsx`

**Interfaces:**
- Consumes: API REST (`/api/auth/*`, `/api/users/me`, `/api/pix-keys/*`) e `@descomplica/shared` (`formatCents`, `validatePixKey`).
- Produces:
  - `AppShell` (Bottom Navigation mobile ≥48×48px + Sidebar desktop ≥1024px + landmarks `header/nav/main`)
  - `MoneyValue` (`amountCents`, `variant: 'neutral' | 'receive' | 'pay'`, sempre com `tabular-nums`, ícone de seta + sinal `+`/`-` para daltonismo)
  - `useToast()` com `aria-live="polite"` + feedback visual
  - `useAuth()` com renovação automática de `accessToken` via `/api/auth/refresh`

- [ ] **Step 1: Inicializar `apps/web` com Vite, React, TypeScript, Tailwind CSS, Radix UI e `vite-plugin-pwa`**
  Configurar proxy `/api -> http://localhost:3333` no `vite.config.ts` e manifesto PWA (`Descomplica Rolês`, `theme_color: '#0F766E'`, `background_color: '#0F172A'`). Instalar dependências com `npm.cmd install`.

- [ ] **Step 2: Implementar tokens cromáticos oficiais (`tokens.css`) e componentes UI acessíveis**
  Aplicar exatamente as cores HEX da spec (Claro, Escuro nativo, Alto Contraste), `prefers-reduced-motion`, `focus-visible` de alto contraste, `MoneyValue` com `tabular-nums` + ícones redundantes, `Modal` (Radix Dialog), `ConfirmDialog` (Radix AlertDialog) e `Toast` com `aria-live="polite"`.

- [ ] **Step 3: Implementar `AppShell`, `LoginPage`, `RegisterPage`, `PixKeysPage` e `ProfilePage`**
  - `PixKeysPage`: listar, cadastrar (seleção de tipo + validação), definir principal e excluir (com `ConfirmDialog`).
  - `ProfilePage`: editar nome, tema (Claro / Escuro / Sistema), Alto Contraste e tamanho de fonte (persistidos via `PATCH /api/users/me` e aplicados imediatamente no `<html>`).

- [ ] **Step 4: Verificar typecheck e build do frontend**
  Run: `npm.cmd run build -w @descomplica/web`
  Expected: PASS (build Vite + TypeScript sem erros).

- [ ] **Step 5: Commit**
  `git add apps/web package-lock.json`
  `git commit -m "feat(web): cria PWA Mobile-First acessivel, Design System, Auth, Pix e Perfil"`

---

### Task 9: Dashboard Financeiro, Workspace do Rolê, Despesas (3 Modos) e Acertos Pix (`apps/web`)

**Files:**
- Create: `apps/web/src/features/dashboard/DashboardPage.tsx`
- Create: `apps/web/src/features/groups/CreateGroupModal.tsx`, `JoinGroupModal.tsx`, `JoinByLinkPage.tsx`, `GroupWorkspacePage.tsx`
- Create: `apps/web/src/features/groups/ParticipantsTab.tsx`
- Create: `apps/web/src/features/expenses/ExpensesTab.tsx`, `ExpenseFormModal.tsx`
- Create: `apps/web/src/features/settlements/SettlementsTab.tsx`, `PixQrModal.tsx`
- Modify: `apps/web/src/App.tsx` (rotas `/`, `/grupos/:id`, `/entrar/:inviteCode`, `/pix`, `/perfil`)

**Interfaces:**
- Consumes: `AppShell`, `MoneyValue`, `useToast`, `Modal`, `ConfirmDialog`, e todos os endpoints da API (`/api/dashboard`, `/api/groups/*`, `/api/groups/:id/expenses/*`, `/api/groups/:id/settlements`, `/api/settlements/*`).

- [ ] **Step 1: Implementar `DashboardPage.tsx`, `CreateGroupModal.tsx`, `JoinGroupModal.tsx` e `JoinByLinkPage.tsx`**
  - Grid 1 coluna mobile / 2 colunas tablet+ com os 2 painéis consolidados (RF03): **"Quanto eu devo"** (terracota + seta saída + `-` + botão "Copiar chave Pix" por credor) e **"Quanto têm para me pagar"** (verde + seta entrada + `+`).
  - Lista de rolês ativos e encerrados com badges de status + botões "Criar rolê" e "Entrar por código".
  - Rota `/entrar/:inviteCode` permitindo ingresso rápido autenticado (redirecionando para login com retorno se não autenticado).

- [ ] **Step 2: Implementar `GroupWorkspacePage.tsx`, `ParticipantsTab.tsx` e `ExpensesTab.tsx` + `ExpenseFormModal.tsx`**
  - Abas acessíveis (Radix Tabs): **Resumo/Acertos**, **Despesas** e **Participantes**.
  - `ExpenseFormModal`: fluxo em etapas curtas (1. Dados e Pagadores → 2. Modo de Rateio: Igualitário / Valor Fixo / Por Item com checkboxes ≥ 44×44px, taxa de serviço e desconto → 3. Resumo da memória de cálculo em tempo real).
  - `ParticipantsTab`: lista de membros, toggle de `Cobrador` e `Admin` (apenas admin), copiar código/link de convite, botão "Iniciar Acerto" (`open -> settling`) e "Sair do rolê" (com `ConfirmDialog`).

- [ ] **Step 3: Implementar `SettlementsTab.tsx` e `PixQrModal.tsx`**
  - **Visão privada do devedor:** cards individuais por cobrador com valor exato, botão "Copiar chave Pix", botão "Ver QR Code / Copia e Cola" (`qrcode.react` com `brCode`), status do pagamento e ação "Já fiz o Pix" (ou "Cancelar envio" enquanto `awaiting_collector_review`, ou reenvio exibindo `rejectionReason` se rejeitado).
  - **Visão privada do cobrador:** fila de recebíveis com botões "Confirmar recebimento" e "Rejeitar" (modal exigindo justificativa).
  - **Banner de encerramento (`closed`):** exibe apenas aviso geral de conclusão sem expor quem pagou primeiro ou por último.
  - Banner informativo discreto com cor Índigo (`#5B21B6`/`#A78BFA`) reservando o espaço da Fase 2 ("Em breve: leitura de nota e validação de comprovante por IA").

- [ ] **Step 4: Verificação final completa (testes + typecheck + build de todos os workspaces)**
  Run: `npm.cmd test; npm.cmd run build`
  Expected: Todos os testes unitários e de integração passando e build de `shared`, `api` e `web` sem erros.

- [ ] **Step 5: Commit**
  `git add apps/web`
  `git commit -m "feat(web): implementa Dashboard, Workspace do Role, Despesas nos 3 modos e Acertos Pix"`
