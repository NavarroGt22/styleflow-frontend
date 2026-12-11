# Agenda menu2 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Render `AdminAgendaMenu2` (Dia + Semana) when `Salon.adminAgendaLayout === 'menu2'`; keep menu1 untouched; no Settings UI.

**Architecture:** Parallel components; dashboard switches by salon flag from GET; backend field already exists.

**Tech Stack:** Next.js admin tabs, Prisma enum `AdminAgendaLayout`, existing appointment APIs.

---

### Task 1: Backend branch isolation
- Ensure backend on `design/melhorias-ui` with existing migration + GET field
- Do not merge to main

### Task 2: Front types
- Add `adminAgendaLayout?: 'menu1' | 'menu2'` to `SalonSettings`

### Task 3: Dashboard switch
- Fetch layout (or from salon already loaded) and render Menu2 vs Menu1

### Task 4: `AdminAgendaMenu2`
- Dia: barbeiros × horas (mock)
- Semana: Figma weekly grid
- Same appointment mutations (status + checkout) via existing APIs

### Task 5: Smoke local
- Default menu1; set DB to menu2 and verify toggle Dia/Semana
