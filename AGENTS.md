# AGENTS.md — Instruções Operacionais do Repositório

Este arquivo define as regras obrigatórias para qualquer pessoa ou agente de IA trabalhando no repositório **Precious**.

## 1. Fonte de Verdade de Invariantes e Regras de Negócio

- **`docs/INVARIANTS.md`** é a fonte única de verdade para todas as invariantes técnicas e regras de negócio do jogo.
- **Antes de implementar** qualquer feature ou refatoração, leia `docs/INVARIANTS.md` e garanta que a mudança não viole nenhuma invariante existente.
- **Ao criar ou alterar** qualquer regra de negócio ou invariante arquitetural, atualize `docs/INVARIANTS.md` no **mesmo Pull Request**.
- Toda nova regra de negócio em `packages/core` **deve** ter testes unitários correspondentes em `packages/core/tests/`.

## 2. Workflow Obrigatório de Git e Pull Requests

- **NUNCA** faça push direto na branch `main` (exceto o bootstrap inicial já concluído).
- **Toda mudança precisa ter um Pull Request** aberto a partir de uma branch dedicada:
  - `feat/<nome-curto>` para novas funcionalidades
  - `fix/<nome-curto>` para correções de bugs
  - `chore/<nome-curto>` para manutenção, CI, docs ou refatoração estrutural
- **Checklist obrigatório antes de abrir/mergear um PR:**
  1. `pnpm typecheck` passando sem erros.
  2. `pnpm lint` passando sem erros.
  3. `pnpm test` passando sem erros.
  4. `pnpm build` passando sem erros.
  5. `docs/INVARIANTS.md` atualizado se alguma regra/invariante mudou.
- **Merge:** agentes autorizados podem fazer merge dos próprios PRs (preferencialmente `--squash --delete-branch`) assim que as verificações estiverem verdes.

## 3. Fronteiras Arquiteturais (Limites entre Camadas)

- **`packages/core`**:
  - Deve ser TypeScript puro, determinístico e **zero dependências** de browser, DOM, React ou PixiJS.
  - Não pode acessar `window`, `document`, `localStorage`, `Date.now()` ou `Math.random()` dentro da simulação (usar PRNG seeded e `dt` injetado).
- **`apps/web`**:
  - Consome `@precious/core` apenas via sua API pública (`packages/core/src/index.ts`).
  - Toda lógica de regra de negócio vive em `packages/core`; `apps/web` cuida apenas de renderização (PixiJS), interface/HUD (React), input (touch/mouse/teclado) e adaptadores de persistência (`StorageAdapter`).
- **Persistência e Backend Futuro**:
  - Leitura e escrita de saves/memorial passam exclusivamente pela interface `StorageAdapter`.
  - Quando backend for ativado, usar **Vercel Serverless Functions** + **Neon Postgres** sem acoplar `packages/core` a HTTP ou SQL.

## 4. Prioridade Mobile-First e Portabilidade Steam

- Toda interação jogável deve funcionar 100% via toque em navegador mobile (tap, drag, pinch/botões de zoom), sem depender de hover ou teclado.
- Mantenha a interface respeitando `env(safe-area-inset-*)` e alvos de toque confortáveis (mínimo ~44px).
- Evite acoplamentos desnecessários a APIs exclusivas de web fora de adaptadores isolados, facilitando o futuro empacotamento desktop/Steam (Tauri/Electron).
