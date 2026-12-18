---
name: "FILO BARBER CLUB"
description: "Warm, dark, high-contrast SaaS admin design system for modern Colombian barbershops."
---

## Overview

FILO BARBER CLUB is a dark-only operational SaaS admin system built for barbershop owners and staff in Colombia. It pairs the tactile warmth of a classic modern barbershop—obsidian espresso surfaces, warm bone typography, and brushed brass gold—with the crisp information density and keyboard-ready clarity of Linear and Cal.com.

The interface is designed for all-day use at the reception desk or on a barber's phone between cuts. Hierarchy relies on disciplined typographic scale (`Anton` in uppercase exclusively for page titles and hero KPI numbers; `Inter` with `tabular-nums` for schedules, prices in COP, and controls), subtle 1px borders, and restrained gold accents reserved for primary actions, active selections, and key metrics.

### Do's and Don'ts

- **Do** use dark theme only (`background` `#0C0B09`, `surface` `#1A1814`, `surface-raised` `#25221C`).
- **Do** use `Anton` (condensed, uppercase) **only** for page titles and big KPI numbers; use `Inter` for everything else.
- **Do** use `12px` (`rounded-md`) for cards and buttons, and `20px` (`rounded-lg`) for large panels, modals, and sheets.
- **Do** use one consistent line icon set (`Lucide` style, 1.75px stroke).
- **Don't** use purple gradients, neon glows, glassmorphism (`backdrop-blur`), or emoji icons anywhere in the UI.
- **Don't** use semantic colors (`success`, `danger`) decoratively; reserve them strictly for status, confirmations, and alerts.

## Colors

The palette is anchored in warm obsidian neutrals and brushed gold (`#D6A84E`), with high-contrast bone white text (`#F4EFE6`) and warm muted taupe (`#A79F90`) for secondary metadata.

- **Background & Surfaces:** `#0C0B09` canvas background, `#1A1814` primary card/sidebar surface, `#25221C` raised surface for popovers, active rows, and hover states, separated by `#33302A` hairline borders.
- **Primary Gold (`#D6A84E`):** Used sparingly for primary CTAs, active navigation indicators, selected time chips, and reserved appointment accents. Hover state shifts to `#E6BB63`.
- **Semantic Status:** `#7CCF8A` (`success`) for active barbers, completed states, and positive trends; `#FF6B5F` (`danger`) for no-shows, destructive actions, conflicts, and the current-time indicator line.

```yaml
colors:
  background: "#0C0B09"
  on-background: "#F4EFE6"
  surface: "#1A1814"
  on-surface: "#F4EFE6"
  surface-raised: "#25221C"
  on-surface-raised: "#F4EFE6"
  border: "#33302A"
  muted: "#A79F90"
  primary: "#D6A84E"
  on-primary: "#271900"
  primary-hover: "#E6BB63"
  on-primary-hover: "#271900"
  primary-container: "#412D00"
  on-primary-container: "#FFDEA6"
  success: "#7CCF8A"
  on-success: "#00210A"
  success-container: "#003916"
  on-success-container: "#A1F6AD"
  danger: "#FF6B5F"
  on-danger: "#410002"
  danger-container: "#690005"
  on-danger-container: "#FFDAD6"
```

## Typography

A strict two-font system: **Anton** (weight 400, uppercase, tight leading) brings barbershop poster authority to page titles and large KPI figures, while **Inter** handles all navigation, schedules, forms, tables, and micro-copy with crisp legibility and `tabular-nums` alignment for COP currency and 12-hour Bogotá timestamps.

Icons: Lucide

```yaml
typography:
  display-lg:
    fontFamily: "Anton"
    fontSize: 40px
    fontWeight: 400
    lineHeight: 44px
    letterSpacing: 0.5px
  display-lg-mobile:
    fontFamily: "Anton"
    fontSize: 32px
    fontWeight: 400
    lineHeight: 36px
    letterSpacing: 0.5px
  headline-lg:
    fontFamily: "Anton"
    fontSize: 32px
    fontWeight: 400
    lineHeight: 36px
    letterSpacing: 0.4px
  headline-md:
    fontFamily: "Anton"
    fontSize: 24px
    fontWeight: 400
    lineHeight: 28px
    letterSpacing: 0.3px
  title-lg:
    fontFamily: "Inter"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.2px
  title-md:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: -0.1px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.2px
```

## Layout & Spacing

Desktop (`1440px`) uses a persistent `248px` left sidebar (`#1A1814`) with a `1px` right border (`#33302A`) and a fluid main workspace (`#0C0B09`) with `24px`–`32px` padding and a 12-column CSS Grid for dashboards, barber cards, and weekly calendars. Mobile (`390px`) uses a sticky `56px` top bar with the active shop switcher, a single-column scrolling workspace with `16px` horizontal padding, and a fixed `64px` bottom tab bar (`Inicio`, `Agenda`, `Barberos`, `Más`) with generous `44px+` touch targets.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 24px
```

## Elevation & Depth

Depth is conveyed through tonal surface stepping (`background` `#0C0B09` → `surface` `#1A1814` → `surface-raised` `#25221C`) paired with crisp `1px` borders (`#33302A`) and soft, diffused dark ambient shadows (`0 8px 24px rgba(0,0,0,0.45)`) only on floating drawers, bottom sheets, modals, and dropdown menus. No glassmorphism or backdrop blur is used.

## Shapes

Cards, buttons, inputs, and appointment blocks use a consistent `12px` radius (`md`). Large panels, side drawers, modals, and mobile bottom sheets use a `20px` radius (`lg`). Status pills and avatars use `9999px` (`full`).

```yaml
rounded:
  sm: 8px
  DEFAULT: 12px
  md: 12px
  lg: 20px
  full: 9999px
```

## Motion & Micro-interaction

Interactions feel crisp and immediate: button hovers, chip selections, and toggle switches settle in `120ms`. Side panels on desktop and bottom sheets on mobile enter with a `220ms` decelerating curve and exit in `150ms`. Loading skeletons use a subtle opacity pulse without layout shifts.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Language & Tone:** Natural Colombian Spanish (`tú` form, warm, direct, professional). Avoid robotic translations or overly formal corporate phrasing.
- **Formatting:** Currency in Colombian Pesos (`$45.000`, `$240.000` with dot thousands separator and no decimals); time in 12-hour Bogotá format (`9:00 a. m.`, `2:30 p. m.`); dates in Spanish (`Jueves 17 de diciembre`).
- **Terminology:** Consistent domain terms: *Cita*, *Barbero*, *Servicio*, *Cliente*, *Ausencia*, *Sede*, *No vino*, *Reservada*, *Cancelada*.
- **Actions & States:** Verb-first labels (`+ Nueva cita`, `Guardar horario`, `Agregar ausencia`, `Cancelar cita`). Empty states explain what's missing and offer the next action; error states state what happened and how to retry or resolve.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
