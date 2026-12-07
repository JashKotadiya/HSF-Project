---
name: HSF Project
description: Volunteer and nonprofit project matching for the Human Service Forum
colors:
  lavender: "#EDE9FF"
  accent: "#A792FF"
  ink: "#1A1A1A"
  purple: "#4A0E99"
  cyan: "#2182BF"
  pale: "#D3E6F2"
  deep: "#092130"
  mid: "#114160"
  canvas: "#F4F6F8"
  surface: "#FFFFFF"
  wash: "#F7F8FB"
  hairline: "rgba(9, 33, 48, 0.08)"
  muted: "rgba(26, 26, 26, 0.6)"
  faint: "rgba(26, 26, 26, 0.35)"
typography:
  display:
    fontFamily: "Work Sans, Open Sans, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.03em"
  body:
    fontFamily: "Open Sans, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "0"
  label:
    fontFamily: "Open Sans, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    letterSpacing: "0.06em"
rounded:
  control: "8px"
  panel: "12px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "40px"
components:
  button-primary:
    backgroundColor: "{colors.mid}"
    textColor: "#FFFFFF"
    rounded: "{rounded.control}"
    padding: "10px 16px"
  button-primary-hover:
    backgroundColor: "{colors.deep}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.mid}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
  link:
    textColor: "{colors.mid}"
---

## Overview

HSF Project is a calm product app for volunteers and nonprofits. Layout is list-first and restrained. Optical depth comes from stepped light surfaces and hairlines, not drop shadows. Color and type stay locked to the Human Service Forum brand guide on a light canvas.

## Colors

- Canvas is `#F4F6F8`. Raised surfaces are `#FFFFFF`. Hover and selected rows use `#F7F8FB`.
- Body text is ink `#1A1A1A`. Secondary text is ink at 60%. Muted text is ink at 35%.
- Primary actions, active nav, focus rings, and text links use mid navy `#114160`.
- Purple `#4A0E99` is for the wordmark only.
- Lavender is a rare wash (selected rows, a soft radial behind the sign-in title), not a gradient hero.
- Do not introduce a dark theme, YC orange, Inter-as-default, or a slate-only palette.

## Typography

- Headings: Work Sans semibold with `letter-spacing: -0.03em`.
- Body and UI: Open Sans.
- Existing small labels may use 11px and `letter-spacing: 0.06em`. Do not add new eyebrows.
- Counts and metrics use `font-variant-numeric: tabular-nums`.
- Status is a short word in ink, not a colored pill on every row.

## Layout

- Sticky nav stays thin (64-72px) and one line at desktop.
- Content max width is about `max-w-7xl` with generous horizontal padding.
- Lists are rows separated by one hairline. Cards are reserved for a single focused object.
- Filters sit in a quiet column or control row.

## Elevation & Depth

- Canvas is `#F4F6F8`. Cards and panels sit on white so the step reads without a drop shadow.
- Borders are a 1px hairline, `rgba(9, 33, 48, 0.08)`, brightening to `0.18` on hover.
- Cards and panels use a top-edge specular: `inset 0 1px 0 rgba(255, 255, 255, 0.85)`.
- Interactive cards lift `2px` on hover over `200ms ease-out`. Forms stay still.
- Feature cards add a faint dot field and a lavender pointer spotlight around 7% opacity.
- Overlay panels (messages, tour) may use one soft offset shadow so they separate from the page.

## Shapes

- Controls: about 8px radius.
- Panels that need a boundary: about 12px radius.
- One radius system across the app.

## Components

- Primary button: solid `#114160` with white text, specular top edge, `active:scale(0.98)`.
- Secondary button: white surface, hairline border, `#114160` text.
- Danger: restrained red border and text.
- Shared transitions: `150ms cubic-bezier(0.16, 1, 0.3, 1)` on transform and background.
- Nav current item uses a 2px navy underline.
- Auth role tabs use a sliding underline indicator.

## Do's and Don'ts

- Do keep Open Sans / Work Sans and the HSF hex palette on a light canvas.
- Do prefer hairline lists over nested cards.
- Do polish empty, loading, and error states to match real content geometry.
- Don't ship a dark theme from this pass.
- Don't add a command palette unless separately requested.
- Don't change routes, nav labels, form fields, or product behavior during a visual pass.
