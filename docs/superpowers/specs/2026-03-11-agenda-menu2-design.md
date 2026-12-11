# Design: Agenda admin menu2 (layout paralelo)

**Data:** 2026-03-11  
**Produto:** MeuCorteJá  
**Branch:** `design/melhorias-ui` (front) + branch espelho no back  
**Status:** aguardando review do humano antes do plano de implementação

---

## 1. Objetivo

Entregar um layout novo da **Agenda admin** (`menu2`) lado a lado com o layout atual (`menu1`), escolhido por flag no **Salon** alterada **só no banco** (sem Settings / sem controle dos barbeiros).

Produção permanece em `menu1` até o dono do produto mudar o valor no banco.

---

## 2. Decisões travadas

| Item | Decisão |
|------|--------|
| Escopo UI | Só Agenda admin |
| menu1 | `AdminAgendaTab` atual, quase intocado |
| menu2 | Componente novo `AdminAgendaMenu2` |
| Visões menu2 | **Dia** (mock verde: barbeiros × horários) + **Semana** (Figma: dias × horas) |
| Toggle Dia/Semana | Dentro do menu2 |
| Config | Campo no `Salon`, default `menu1` |
| Quem troca layout | Operação no banco (SQL / Prisma Studio). **Sem tela Settings** |
| Mobile RN | Fora desta entrega |
| Merge produção | Só quando o humano pedir; branch isolada |

---

## 3. Contrato de dados

### 3.1 Prisma (`Salon`)

```prisma
adminAgendaLayout String @default("menu1") // "menu1" | "menu2"
```

- Migration nova na branch de design do backend.
- Validação Zod no update de salão: opcional; se exposto no PUT, restringir a OWNER/ops — **preferência desta entrega:** só ler no GET; escrita via banco para evitar barbeiro/recepção mudar layout.

### 3.2 API

- GET salão (payload admin já usado pelo dashboard) inclui `adminAgendaLayout`.
- Sem endpoint novo.
- Sem UI de edição do campo.

### 3.3 Front types

- `SalonSettings.adminAgendaLayout?: 'menu1' | 'menu2'`
- Default de leitura: se ausente/`undefined` → tratar como `'menu1'`.

---

## 4. Arquitetura UI

```
AdminDashboard (aba agenda)
  ├─ se adminAgendaLayout === 'menu2' → AdminAgendaMenu2
  └─ senão → AdminAgendaTab (menu1)
```

### 4.1 `AdminAgendaMenu2`

- Header: título “Agenda de atendimentos”, filtros (barbeiro, data), toggle **Dia | Semana**, ações Exportar / Novo agendamento (reusar fluxos existentes do menu1 quando possível).
- **Visão Dia:** grade barbeiro (linhas) × horas (colunas); blocos de status coloridos; KPI cards opcionais no topo; popover/detalhe do agendamento (ações já existentes: iniciar, reagendar, cancelar, checkout).
- **Visão Semana:** espelhar Figma `Calendário semanal` (node `2:119`): colunas Seg–Dom, eixo de horas, eventos coloridos **por barbeiro**, legenda, “Hoje”, navegação de semana, rodapé com contagem / fuso.
- Dados: mesmos endpoints de appointments / professionals / salon do menu1.
- Skills de apoio: Figma design-to-code + taste-skill (anti-slop) + transitions free onde couber (tabs Dia/Semana, modal).

### 4.2 menu1

- Não redesenhar.
- Só o ponto de escolha no dashboard.

---

## 5. Critérios de aceite

- [ ] Com `adminAgendaLayout = 'menu1'` (default), a Agenda é idêntica à atual.
- [ ] Com `= 'menu2'`, abre o layout novo com toggle Dia/Semana.
- [ ] Não existe controle de layout em Settings / Meu WhatsApp / Perfil do barbeiro.
- [ ] Mudança de layout só via banco + reload do admin.
- [ ] Branch `design/melhorias-ui` não mergeada na principal nesta fase.
- [ ] Sem regressão nas mutações (criar, status, checkout) na visão Dia no mínimo; Semana pelo menos visual + clique abre detalhe.

---

## 6. Fora de escopo (explícito)

- Tela Settings / toggle para barbeiros ou OWNER na UI
- React Native
- Redesign de Fila, Marketing, Financeiro, etc.
- Publicar / merge em `main` / `frontend-only` sem pedido explícito

---

## 7. Referências

- Figma design: https://www.figma.com/design/e9Jr0P4p0kwpRfhiXg06xQ/Sem-t%C3%ADtulo?node-id=2-119  
- Figma proto: https://www.figma.com/proto/e9Jr0P4p0kwpRfhiXg06xQ/Sem-t%C3%ADtulo?node-id=0-1  
- Mock Dia: assets da conversa (Agenda verde / barbeiros × horário)
- Código âncora: `components/admin/tabs/AdminAgendaTab.tsx`, `AdminDashboard.tsx`, `prisma/schema.prisma` (`Salon`)

---

## 8. Self-review

- Sem placeholders `TBD` críticos.
- Settings de layout **fora** (pedido do humano).
- menu1/menu2 e Dia/Semana sem contradição.
- Escopo só Agenda; RN adiado.
