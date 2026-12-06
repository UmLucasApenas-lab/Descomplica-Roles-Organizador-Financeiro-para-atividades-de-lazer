# Especificação Técnica — Descomplica Rolês (Fase 1: Núcleo Funcional)

**Data:** 2026-12-06  
**Status:** Em revisão  
**Fonte:** `Documentação de projeto Descomplica Roles Organizador de atividades de lazer.pdf`

---

## 1. Objetivo e Escopo

O **Descomplica Rolês** é um Web App / PWA Mobile-First voltado para gestão e divisão justa de despesas em encontros e viagens em grupo ("Rolês"), eliminando cálculos manuais e constrangimentos financeiros.

O projeto está dividido em **duas fases**:
- **Fase 1 (escopo desta especificação):** Núcleo funcional completo de ponta a ponta — autenticação JWT, perfil e chaves Pix (RF01–RF03), gestão de grupos/rolês e múltiplos cobradores (RF04–RF06), múltiplas despesas e motor de rateio nos 3 modos (RF07–RF11), motor de acertos com simplificação de transferências, Pix Copia e Cola / BR Code, confirmação manual pelo cobrador, privacidade estrita entre cobrador e devedor e fechamento condicionado a 100% de quitação (RF15, RF16, RF18, RF19), sobre interface PWA Mobile-First acessível (WCAG 2.1 AA, Light/Dark + paleta oficial).
- **Fase 2 (próximo ciclo — fora desta implementação, mas com schema preparado):** Leitura automatizada de cupons fiscais via Gemini API + revisão interativa pós-IA (RF12–RF14) e validação automatizada de comprovantes Pix via Gemini API + antifraude de hash e E2E ID (RF17).

### Critérios de Sucesso da Fase 1
1. Um grupo de usuários consegue se cadastrar, registrar chaves Pix, criar um rolê, entrar por código/link, lançar múltiplas despesas com múltiplos pagadores nos 3 modos de rateio (`equal`, `custom_fixed`, `by_item`) e entrar em modo de acerto (`settling`).
2. Cada devedor visualiza **exclusivamente** suas próprias dívidas (com chave Pix e QR Code BR Code de cada cobrador); cada cobrador visualiza **exclusivamente** os seus recebíveis. Nenhum terceiro tem acesso a dívidas ou status de quitação alheios.
3. O sistema bloqueia o encerramento (`closed`) enquanto existir qualquer pendência não confirmada e transita automaticamente para `closed` quando 100% dos pagamentos forem confirmados.
4. Todos os cálculos financeiros operam em centavos inteiros (`INTEGER`) com soma exata garantida por testes unitários.
5. A API REST está documentada em OpenAPI/Swagger (`/docs`) e a interface atende WCAG 2.1 AA, modo escuro nativo, alto contraste e `tabular-nums`.

---

## 2. Arquitetura e Stack

### 2.1 Monorepo (`npm workspaces`)
```text
descomplica-roles/
├── package.json                  # Workspaces: packages/*, apps/*
├── packages/
│   └── shared/                   # Schemas Zod, tipos TS, validadores Pix, formatação R$, gerador BR Code
├── apps/
│   ├── api/                      # Fastify 5 + TypeScript + Drizzle ORM + Swagger/OpenAPI
│   │   └── src/
│   │       ├── config/           # Variáveis de ambiente (validadas via Zod)
│   │       ├── db/               # schema.ts (10 tabelas), client pg, migrations
│   │       ├── plugins/          # auth (JWT + refresh), swagger, error-handler, cors
│   │       └── modules/
│   │           ├── auth/
│   │           ├── pix/
│   │           ├── groups/
│   │           ├── expenses/
│   │           ├── split-engine/
│   │           ├── settlement-engine/
│   │           └── settlements/
│   └── web/                      # React 19 + Vite + TypeScript + Tailwind CSS + Radix UI + PWA
│       └── src/
│           ├── components/ui/    # Design System acessível (Radix + paleta oficial)
│           ├── components/layout/# Shell responsivo (Bottom Nav mobile / Sidebar desktop)
│           ├── features/         # auth, dashboard, groups, expenses, settlements, pix, settings
│           └── lib/              # api client, auth context, theme/a11y provider
└── docs/superpowers/
    ├── specs/
    └── plans/
```

### 2.2 Stack Escolhida
- **Frontend:** React + Vite + TypeScript + Tailwind CSS + Radix UI + TanStack Query + React Router + `lucide-react` + `qrcode.react` + `vite-plugin-pwa`.
- **Backend:** Node.js 24 + Fastify + `fastify-type-provider-zod` + `@fastify/swagger` + `@fastify/swagger-ui` + `@fastify/jwt` + `@fastify/cookie` + `bcryptjs` (hash seguro sem dependência nativa no Windows, compatível com RNF04).
- **Banco de Dados:** PostgreSQL em nuvem (Supabase ou Neon via `DATABASE_URL` com suporte SSL) acessado por **Drizzle ORM** (`drizzle-orm/node-postgres` + `pg`) e migrações SQL via `drizzle-kit`.
- **Testes:** Vitest (unitários para `packages/shared`, `split-engine`, `settlement-engine`; integração da API com Fastify `inject` e PGlite em memória/local para rodar testes SQL reais sem tocar o banco em nuvem).

---

## 3. Modelo de Banco de Dados (PostgreSQL — 10 Tabelas)

Todas as 10 tabelas definidas na documentação são criadas desde a Fase 1, com valores monetários em `INTEGER` (centavos) e colunas da Fase 2 como `nullable`:

1. **`users`**: `id` (UUID PK), `name`, `email` (UNIQUE), `password_hash`, `accessibility_prefs` (JSONB: `{ theme, highContrast, fontSize }`), `created_at`, `deleted_at`.
2. **`user_pix_keys`**: `id` (UUID PK), `user_id` (FK -> `users`), `key_type` (ENUM: `cpf`, `cnpj`, `email`, `phone`, `random`), `pix_key`, `holder_name`, `is_primary` (BOOLEAN), `created_at`.
3. **`groups`**: `id` (UUID PK), `name`, `description`, `invite_code` (VARCHAR(12) UNIQUE), `status` (ENUM: `open`, `settling`, `closed`), `created_by` (FK -> `users`), `event_date` (DATE), `created_at`.
4. **`group_members`**: `id` (UUID PK), `group_id` (FK -> `groups`), `user_id` (FK -> `users`), `role` (ENUM: `admin`, `member`), `is_collector` (BOOLEAN DEFAULT FALSE), `joined_at`. Restrição `UNIQUE (group_id, user_id)`.
5. **`expenses`**: `id` (UUID PK), `group_id` (FK -> `groups`), `created_by` (FK -> `users`), `title`, `establishment`, `split_type` (ENUM: `equal`, `custom_fixed`, `by_item`), `subtotal_cents`, `service_fee_cents`, `discount_cents`, `total_cents`, `receipt_image_url` (nullable), `ai_raw_json` (JSONB nullable), `created_at`.
6. **`expense_payers`**: `id` (UUID PK), `expense_id` (FK -> `expenses` ON DELETE CASCADE), `user_id` (FK -> `users`), `pix_key_id` (FK -> `user_pix_keys` nullable), `amount_paid_cents`.
7. **`expense_items`**: `id` (UUID PK), `expense_id` (FK -> `expenses` ON DELETE CASCADE), `name`, `quantity` (NUMERIC(10,3)), `unit_price_cents`, `total_cents`.
8. **`item_consumers`**: `id` (UUID PK), `item_id` (FK -> `expense_items` ON DELETE CASCADE), `user_id` (FK -> `users`), `share_weight` (NUMERIC(5,2) DEFAULT 1.00).
9. **`expense_splits`**: `id` (UUID PK), `expense_id` (FK -> `expenses` ON DELETE CASCADE), `user_id` (FK -> `users`), `amount_owed_cents`, `is_custom_fixed` (BOOLEAN DEFAULT FALSE).
10. **`settlements`**: `id` (UUID PK), `group_id` (FK -> `groups`), `from_user_id` (FK -> `users`), `to_user_id` (FK -> `users`), `receiver_pix_key_id` (FK -> `user_pix_keys` nullable), `amount_cents`, `status` (ENUM: `pending`, `ai_validating`, `awaiting_collector_review`, `confirmed`, `rejected`), `proof_url` (nullable), `proof_file_hash` (nullable), `pix_e2e_id` (VARCHAR UNIQUE nullable), `ai_confidence_score` (NUMERIC(3,2) nullable), `ai_extracted_json` (JSONB nullable), `validated_by` (ENUM: `ai`, `collector` nullable), `rejection_reason` (nullable), `paid_at` (nullable), `confirmed_at` (nullable).

**Invariante de privacidade obrigatória:** toda consulta de leitura em `settlements` voltada ao usuário final aplica `WHERE (from_user_id = currentUser.id OR to_user_id = currentUser.id)`.

---

## 4. Módulos de Domínio e Regras de Negócio

### 4.1 Auth & Perfil (`modules/auth`)
- Registro com validação de e-mail único e hash `bcryptjs` (salt rounds = 10).
- Login retorna `accessToken` JWT (15 min) + seta cookie `HttpOnly` `refreshToken` (7 dias, `SameSite=Lax`).
- Endpoints: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/users/me`, `PATCH /api/users/me`, `DELETE /api/users/me` (soft delete quando houver histórico financeiro).

### 4.2 Chaves Pix & BR Code (`modules/pix` + `packages/shared`)
- Endpoints: `GET /api/pix-keys`, `POST /api/pix-keys`, `PATCH /api/pix-keys/:id`, `DELETE /api/pix-keys/:id`.
- Validação de formato por `key_type` (CPF 11 dígitos, CNPJ 14 dígitos, e-mail válido, telefone E.164 `+55...`, chave aleatória UUID).
- Ao marcar `is_primary = true`, transação ACID desmarca as demais chaves do usuário. A primeira chave cadastrada é automaticamente principal.
- **Gerador BR Code (EMV QRCPS):** função pura em `packages/shared` que gera payload Pix Copia e Cola estático com chave, nome do titular (normalizado sem acentos, máx. 25 chars), cidade padrão (`BRASIL`), valor exato (`amount_cents / 100`) e CRC16-CCITT.

### 4.3 Grupos / Rolês (`modules/groups`)
- Endpoints: `GET /api/groups`, `POST /api/groups`, `POST /api/groups/join`, `GET /api/groups/:id`, `PATCH /api/groups/:id`, `DELETE /api/groups/:id`, `POST /api/groups/:id/invite-code/regenerate`, `PATCH /api/groups/:id/members/:memberId`, `DELETE /api/groups/:id/members/me`.
- `invite_code`: gerado a partir de prefixo normalizado do nome + 4 caracteres alfanuméricos sem ambiguidade (ex.: `CHURRAS-84K2`, máx. 12 chars), com retry em caso de colisão.
- Criador entra automaticamente como `role: 'admin'` e `is_collector: true`.
- **Transições de status:**
  - `open -> settling`: apenas `admin`. Executa `SettlementEngine` dentro de transação ACID, cria os registros em `settlements` (removendo eventuais pendentes anteriores se reaberto) e muda o grupo para `settling`. Caso o rolê não tenha pendências (saldos zerados), encerra direto para `closed`.
  - `settling -> open`: permitido ao `admin` apenas se nenhum `settlement` estiver `confirmed`.
  - `* -> closed`: bloqueado para alteração manual caso exista qualquer `settlement` com `status !== 'confirmed'` (retorna `409 Conflict`).
- **Saída voluntária:** bloqueada (`409 Conflict`) se o usuário tiver saldo líquido diferente de zero ou `settlement` não confirmado no grupo.

### 4.4 Despesas e Split Engine (`modules/expenses`, `modules/split-engine`)
- Endpoints: `GET /api/groups/:id/expenses`, `POST /api/groups/:id/expenses`, `GET /api/groups/:id/expenses/:expenseId`, `PATCH /api/groups/:id/expenses/:expenseId`, `DELETE /api/groups/:id/expenses/:expenseId`.
- Permitido criar/editar/excluir apenas quando `group.status === 'open'`.
- Valida que a soma de `expense_payers[].amount_paid_cents` é exatamente igual a `total_cents` (`subtotal_cents + service_fee_cents - discount_cents`).
- **Algoritmos do `SplitEngine` (puro, determinístico, em centavos):**
  1. **`equal`:** `base = Math.floor(total / n)`, resto `r = total % n` distribuído `+1` centavo para os primeiros `r` participantes ordenados por `userId` ascendente.
  2. **`custom_fixed`:** soma os valores fixos; se `sumFixed > total`, erro de validação `422`; se não houver participantes não-fixos e `sumFixed !== total`, erro `422`; redistribui `total - sumFixed` igualmente entre os demais usando o algoritmo `equal`.
  3. **`by_item`:** cada item tem seu `total_cents` dividido entre seus `item_consumers` proporcionalmente a `share_weight` (usando método do maior resto / Hamilton com desempate determinístico por `userId`). Em seguida, `service_fee_cents` (acréscimo) e `discount_cents` (desconto) são distribuídos proporcionalmente ao subtotal de cada participante também pelo método do maior resto, garantindo `sum(amount_owed_cents) === total_cents`.

### 4.5 Settlement Engine, Acertos e Dashboard (`modules/settlement-engine`, `modules/settlements`)
- **Algoritmo do `SettlementEngine` (puro):**
  - Para cada membro, `netBalance = sum(amount_paid_cents) - sum(amount_owed_cents)`.
  - Separa credores (`netBalance > 0`) e devedores (`netBalance < 0`), ordenados por magnitude decrescente (desempate por `userId`).
  - Emparelha iterativamente o maior devedor com o maior credor transferindo `min(debt, credit)`, minimizando o número de transferências Pix.
  - Vincula a `receiver_pix_key_id` usada pelo credor nas despesas (ou sua chave Pix principal em `user_pix_keys`).
- **Endpoints de Acertos (com privacidade estrita):**
  - `GET /api/dashboard`: retorna `{ totalOwedCents, totalToReceiveCents, debtsByGroup, receivablesByGroup, groups }` filtrando estritamente os `settlements` onde `from_user_id = currentUser.id` (para `debtsByGroup`) ou `to_user_id = currentUser.id` (para `receivablesByGroup`).
  - `GET /api/groups/:id/settlements`: retorna `{ myDebts, myReceivables, groupStatus, closedSummary? }` exclusivamente para o usuário autenticado.
  - `POST /api/settlements/:id/mark-paid`: apenas `from_user_id` pode chamar (status `pending` ou `rejected` -> `awaiting_collector_review`, registra `paid_at`).
  - `POST /api/settlements/:id/confirm`: apenas `to_user_id` pode chamar (status `pending` ou `awaiting_collector_review` -> `confirmed`, `validated_by: 'collector'`, registra `confirmed_at`). Dentro da mesma transação ACID, verifica se restam `settlements` com `status !== 'confirmed'` no grupo; se zero, atualiza `groups.status = 'closed'`.
  - `POST /api/settlements/:id/reject`: apenas `to_user_id` pode chamar (exige `rejection_reason`, status -> `rejected`).
  - `DELETE /api/settlements/:id/mark-paid`: apenas `from_user_id` pode cancelar envio enquanto `status === 'awaiting_collector_review'` (volta para `pending`).

---

## 5. Interface Web PWA e Acessibilidade (WCAG 2.1 AA)

### 5.1 Design System e Paleta Oficial
Tokens CSS aplicados via custom properties (`:root`, `.dark`, `.high-contrast`):
- **Primária (Marca/Ações):** `#0F766E` (Claro) / `#2DD4BF` (Escuro)
- **Destaque IA (reservado p/ Fase 2):** `#5B21B6` (Claro) / `#A78BFA` (Escuro)
- **Positivo / A Receber / Quitado:** `#15803D` (Claro) / `#4ADE80` (Escuro)
- **Atenção / A Pagar (Dívida):** `#C2410C` (Claro) / `#FB923C` (Escuro)
- **Erro Crítico / Exclusão:** `#B91C1C` (Claro) / `#F87171` (Escuro)
- **Aviso / Aguardando Confirmação:** `#B45309` (Claro) / `#FBBF24` (Escuro)
- **Superfícies:** `#F8FAFC` fundo e `#FFFFFF` cards (Claro) / `#0F172A` fundo e `#1E293B` cards (Escuro)
- **Texto Principal:** `#0F172A` (Claro) / `#F1F5F9` (Escuro)
- **Tipografia Numérica:** `font-variant-numeric: tabular-nums` em todos os componentes monetários.

### 5.2 Requisitos de Inclusão Implementados
- Landmarks semânticos (`header`, `nav`, `main`, `section`) e hierarquia `h1` → `h3`.
- Primitivos Radix UI (`Dialog`, `Tabs`, `Checkbox`, `Select`, `Switch`, `Toast`, `AlertDialog`) garantindo operação 100% por teclado e foco visível (`focus-visible`).
- Alvos de toque mínimos de `48×48px` em ações mobile e `44×44px` em checkboxes/controles.
- Redundância visual para daltonismo: valores a receber sempre exibem `+` + ícone de seta de entrada + rótulo; valores a pagar exibem `-` + ícone de seta de saída + rótulo.
- Feedback via `aria-live="polite"` e toasts visuais; respeito a `prefers-reduced-motion`; confirmação explícita (`AlertDialog`) para ações destrutivas.

---

## 6. Tratamento de Erros e Estratégia de Testes

### 6.1 Contrato de Erro da API
```json
{
  "error": {
    "code": "GROUP_HAS_PENDING_SETTLEMENTS",
    "message": "Não é possível encerrar o rolê enquanto houver pagamentos pendentes."
  }
}
```
Códigos HTTP padronizados: `400` (payload inválido), `401` (não autenticado), `403` (sem permissão / violação de privacidade), `404` (não encontrado), `409` (conflito de estado/unicidade), `422` (regra de negócio/rateio inválida).

### 6.2 Testes Automatizados (Vitest)
1. **Unitários (`packages/shared`, `split-engine`, `settlement-engine`):**
   - Rateio igualitário com restos de centavos (ex.: R$ 100,00 / 3 = 3334, 3333, 3333).
   - Rateio com valor fixo + redistribuição e validações de soma excedente.
   - Rateio por item com múltiplos consumidores, pesos, taxa de serviço 10% e desconto proporcional.
   - Simplificação de transferências com múltiplos pagadores/cobradores e múltiplas despesas.
   - Validação de chaves Pix e geração de payload BR Code com verificação de CRC16.
2. **Integração da API (`apps/api` com Fastify `inject` + PGlite):**
   - Ciclo completo: registro de 3 usuários → cadastro de chaves Pix → criação de rolê → ingresso por código → criação de despesas nos 3 modos → abertura de acerto → pagamentos → fechamento automático em 100%.
   - **Testes explícitos de privacidade (RF18/RNF04):** garantir que usuário C não recebe nenhum dado de dívida entre A e B nos endpoints de dashboard e settlements, e recebe `403` se tentar confirmar/rejeitar/marcar pago um settlement que não lhe pertence.
   - **Testes de bloqueio de fechamento (RF19):** garantir que `PATCH /api/groups/:id` com `status: 'closed'` falha com `409` enquanto houver qualquer pendência não confirmada.
