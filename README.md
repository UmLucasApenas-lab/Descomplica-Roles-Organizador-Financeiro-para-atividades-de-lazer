<div align="center">
  <img src="./apps/web/public/logo-512.png" alt="Logo Descomplica Rolês" width="132" />

  <h1>Descomplica Rolês</h1>
  <p><strong>Organizador financeiro inclusivo e sem constrangimento para encontros, churrascos, viagens e saídas entre amigos.</strong></p>

  <p>
    <img src="https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/React_19-Vite_PWA-315B50?style=for-the-badge&logo=react&logoColor=white" alt="React PWA" />
    <img src="https://img.shields.io/badge/Fastify-OpenAPI_3-172536?style=for-the-badge&logo=fastify&logoColor=white" alt="Fastify" />
    <img src="https://img.shields.io/badge/PostgreSQL-Drizzle_ORM-315B50?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL" />
    <img src="https://img.shields.io/badge/Gemini_API-Structured_Outputs-D9A66F?style=for-the-badge&logo=googlegemini&logoColor=172536" alt="Gemini API" />
    <img src="https://img.shields.io/badge/Acessibilidade-WCAG_2.1_AA-83A995?style=for-the-badge" alt="WCAG 2.1 AA" />
  </p>
</div>

---

> ### 💚 Projeto Sem Fins Lucrativos
> O **Descomplica Rolês** é um projeto **100% gratuito, aberto e sem qualquer objetivo de retorno financeiro ou comercial**. Ele foi criado para fins de estudo, portfólio e utilidade real para grupos de amigos — sem anúncios, sem taxas escondidas, sem intermediação financeira e sem monetização.

---

## ✨ Por que o Descomplica Rolês existe?

Dividir a conta de um churrasco, barzinho ou viagem quase sempre termina em planilhas confusas, centavos que não batem ou mensagens constrangedoras cobrando quem ainda não pagou no grupo.

O **Descomplica Rolês** resolve isso com:
- **Zero exposição social (Privacidade Estrita):** nenhum integrante vê quem está devendo ou quem já pagou — cada devedor visualiza **apenas** suas próprias obrigações e cada cobrador visualiza **apenas** os seus recebíveis.
- **Precisão exata em centavos:** todos os valores são armazenados e calculados em `INTEGER` (centavos), com distribuição determinística de restos e método de Hamilton para taxas/descontos proporcionais.
- **Múltiplos cobradores e múltiplas notas:** várias pessoas podem pagar diferentes contas do mesmo rolê, cada uma com sua própria chave Pix e QR Code BR Code.
- **Fechamento condicionado a 100%:** o rolê só muda para **Encerrado** quando 100% dos pagamentos forem confirmados (automaticamente pela IA ou manualmente pelo cobrador).

---

## 🚀 Funcionalidades Principais

### 1. Gestão de Rolês, Múltiplos Admins e Cobradores
- CRUD completo de rolês (criar, editar, excluir com confirmação, listar ativos e encerrados).
- Geração automática de **código de convite único** (ex.: `CHURRAS-84K2`) e link direto (`/entrar/:codigo`).
- Suporte a **múltiplos administradores** e **múltiplos cobradores** no mesmo rolê, com proteção contra deixar o grupo sem admin.

### 2. Três Modos de Rateio Justo (`SplitEngine`)
- **Igualitário:** divisão exata entre os participantes selecionados com resto de centavos determinístico.
- **Regra de Exceção / Valor Fixo:** fixe um valor específico para quem chegou tarde ou consumiu menos e o sistema redistribui o saldo automaticamente.
- **Por Item Editável:** escolha exatamente quem consumiu cada item da nota, aplicando taxa de serviço (ex.: 10%) e descontos proporcionalmente ao subtotal de cada pessoa.

### 3. Leitura de Nota Fiscal com IA (`ReceiptAI` — Gemini API)
- Envio por **câmera do celular**, galeria ou **PDF** (NFC-e / NF-e).
- Extração estruturada via **Google Gemini API (`gemini-2.5-flash`)** com *Structured Outputs* em JSON (mantendo a chave estritamente no backend) e modo demonstração automático quando sem chave configurada.
- Tela de **revisão interativa pós-IA** com destaque em âmbar para itens de baixa confiança e checkboxes amplos por participante.

### 4. Acertos Pix, QR Code BR Code e Validação por IA + Antifraude (`PaymentValidationAI`)
- **Simplificação de transferências (`SettlementEngine`):** calcula o saldo líquido e gera o plano mínimo de transferências entre devedores e cobradores.
- **Pix Copia e Cola + QR Code estático (EMV BR Code)** com valor exato e CRC16-CCITT.
- **Validação automática de comprovante Pix via Gemini API** com dupla proteção antifraude:
  - Verificação de **hash SHA-256** do arquivo (bloqueia reuso do mesmo comprovante).
  - Verificação de unicidade do **E2E ID do Pix**.
  - Confirmação automática em alta confiança (`>= 85%`) ou envio seguro para conferência manual do cobrador.

### 5. Design Editorial, Acessibilidade (WCAG 2.1 AA) e PWA Mobile-First
- **Modo Claro e Modo Noturno** em 1 clique no topo da tela, com paleta autoral:
  - Azul petróleo `#172536` • Verde fechado `#315B50` • Verde sálvia `#83A995` • Areia `#E8E5DC` • Off-white `#F7F7F3` • Terracota `#D9A66F`
- **Botão Flutuante de Acessibilidade (FAB):** alternância rápida de tema, fonte ampliada, **Alto Contraste (WCAG AA+)** e redução de animações.
- **Redundância para daltonismo** (cor + ícone + sinal `+`/`-`), `tabular-nums` em valores monetários, navegação integral por teclado (Radix UI) e `aria-live="polite"`.

---

## 🏗️ Arquitetura do Monorepo

```text
descomplica-roles/
├── packages/
│   └── shared/       # Schemas Zod, formatador de centavos, validadores Pix e gerador EMV BR Code
├── apps/
│   ├── api/          # Fastify 5 + Swagger/OpenAPI (/docs) + Drizzle ORM (10 tabelas PostgreSQL)
│   └── web/          # React 19 + Vite + Tailwind CSS + Radix UI + TanStack Query + PWA
└── docs/
    └── superpowers/  # Especificações técnicas e planos das Fases 1 e 2
```

---

## 🛠️ Como Rodar Localmente

### Pré-requisitos
- **Node.js 20+** (testado em Node 24)
- Banco **PostgreSQL** (Supabase, Neon ou local) — *ou use o modo embutido em disco (`pglite://`) para testar em segundos sem instalar banco!*

### Passo a passo

1. **Clone o repositório e instale as dependências:**
   ```bash
   git clone https://github.com/UmLucasApenas-lab/Descomplica-Roles-Organizador-Financeiro-para-atividades-de-lazer.git
   cd Descomplica-Roles-Organizador-Financeiro-para-atividades-de-lazer
   npm install
   ```

2. **Configure as variáveis de ambiente:**
   Copie `.env.example` para `.env`:
   - Para **Supabase / Neon / PostgreSQL**: informe sua `DATABASE_URL` e rode `npm run db:push`.
   - Para **testar localmente sem instalar banco**: use `DATABASE_URL="pglite://../../data/pgdata"` (as 10 tabelas são criadas automaticamente em disco).
   - Para **OCR de notas e validação real de comprovantes Pix**: preencha `GEMINI_API_KEY` com uma chave do [Google AI Studio](https://aistudio.google.com/) (se ficar vazia, o app opera em modo demonstração automático).

3. **Inicie a API e o Frontend em dois terminais:**
   ```bash
   npm run dev:api
   npm run dev:web
   ```

4. **Acesse no navegador:**
   - **App Web / PWA:** `http://localhost:5173`
   - **Documentação da API (Swagger UI):** `http://localhost:3333/docs`

---

## 🌐 Deploy Gratuito em Produção (Vercel + Render + Supabase)

O projeto já inclui `render.yaml`, `apps/web/vercel.json` e o adaptador privado `SupabaseStorage` pronto para subir com **custo R\$ 0**:

1. **Banco + Storage no Supabase (grátis):**
   - Crie um projeto gratuito no [Supabase](https://supabase.com/).
   - Em **Storage**, crie um bucket **privado** chamado `descomplica-files`.
   - Copie a `DATABASE_URL` (Session/Transaction Pooler), a `SUPABASE_URL` e a `SUPABASE_SERVICE_ROLE_KEY`.
   - Aplique o schema das 10 tabelas uma única vez: `DATABASE_URL="<sua-url>" npm run db:push`.
2. **Backend API no Render (grátis):**
   - Crie um **Blueprint** ou **Web Service** no [Render](https://render.com/) conectado a este repositório (o arquivo `render.yaml` configura build e start automaticamente).
   - Preencha as variáveis: `DATABASE_URL`, `GEMINI_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` e `CORS_ORIGIN` (URL do seu app na Vercel).
3. **Frontend PWA na Vercel (grátis):**
   - Importe este repositório na [Vercel](https://vercel.com/), defina **Root Directory** como `apps/web` e adicione a variável `VITE_API_URL` apontando para a URL da sua API no Render (ex.: `https://descomplica-roles-api.onrender.com`).

---

## 🧪 Testes e Verificação

A suíte automatizada cobre motor de rateio, motor de acertos, validadores Pix/BR Code, CRUDs, privacidade estrita (`403` para terceiros), bloqueio de fechamento prematuro (`409`), leitura de notas via IA e antifraude de comprovantes (`SHA-256` + `E2E ID`):

```bash
npm test
npm run typecheck
npm run build
```

---

## 📄 Aviso de Uso e Licença

Este projeto tem caráter exclusivamente **educacional, comunitário e sem fins lucrativos**. Nenhuma transação financeira é processada pelo aplicativo — os pagamentos ocorrem diretamente entre os participantes em seus próprios aplicativos bancários via Pix.
