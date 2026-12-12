# Design System: Jatayu
**Project ID:** Jatayu / jatayu-frontend-main

## 1. Visual Theme & Atmosphere
Jatayu embodies an **authoritative, high-performance, editorial-cyberpunk aesthetic** tailored for high-stakes expert consultations. The interface harmonizes industrial precision with warm human craft, balancing dark bunker surfaces (`#080A10`, `#0B0D14`) with crisp studio white surfaces (`#FFFFFF`) and vibrant pomegranate fire accents (`#E53B17`, `#D63614`).

- **Mood:** Premium, disciplined, architectural, and tactile.
- **Density:** High-information density balanced with generous structural breathing room (4-column grid, 24px container padding, strict modular scale).
- **Signature Motifs:** 
  - Asymmetric angled polygon header & footer banners (`clip-path` cuts).
  - Chamfered corner silhouette cards with 45-degree corner bevels.
  - Centered diamond rule dividers adorned with the signature `✦` star glyph.
  - Glowing live status indicators, pulse rings, and tactile micro-interactions.

---

## 2. Color Palette & Roles

### Dark Bases & Ink Surfaces
- **Obsidian Bunker (`#080A10`):** Used for foundational canvas backgrounds, active call rooms, modal overlays, and deep contrast headers.
- **Midnight Ink (`#0B0D14`):** Primary text color on light surfaces, angled polygon headers, and structural card roofs.
- **Shark / Woodsmoke (`#14171D`, `#21242B`):** Elevated dark surfaces, floating control docks, and dark panel containers.
- **Tuna Charcoal (`#34363B`):** Subtle border strokes and secondary separators on dark themes.

### Brand Accents & State Colors
- **Pomegranate Red-Orange (`#E53B17`):** Primary brand accent, primary CTA buttons, active state outlines, and focus rings.
- **Thunderbird Flame (`#D63614`):** Hover and pressed states for primary action triggers and gradient overlays.
- **Tango Ember (`#E9681E`):** Secondary gradient stops and warm highlight elements.
- **Emerald Green (`#34C759` / `#10B981`):** Positive delta badges, verification badges, active connection indicators, and payment success states.
- **Amber Gold (`#FFBC09` / `#F59E0B`):** Star ratings, credit badges, and waiting room countdown timer rings.

### Surface Lights & Neutrals
- **Pure Studio White (`#FFFFFF`):** Card bodies, content containers, and elevated modal sheets.
- **Gallery Canvas (`#F0F0F0`):** Section background wrappers and page backdrops.
- **Mercury Gray (`#E6E6E6` / `#E2E8F0`):** Standard component borders, card dividers, and neutral button strokes.
- **Seashell Tint (`#F1F1F1` / `#F8FAFC`):** Table headers, inactive filter chips, input fields, and radio card hover backdrops.
- **Light Pomegranate Mist (`color-mix(in srgb, #E53B17 8%, #FFFFFF)`):** Sent chat bubbles, active radio selections, and highlighted conversation rows.

### Editorial Grays & Typography Scales
- **Scorpion Charcoal (`#5E5E5E`):** Secondary body text, subtitle descriptions, and form labels.
- **Dove Gray (`#686868`):** Meta labels, date indicators, and subdued helper text.
- **Silver Chalice (`#9E9E9E` / `#CCCCCC`):** Inactive star ratings, placeholder text, and muted icon glyphs.

---

## 3. Global Typography Design System

### 3.1 Design System Overview
- **Purpose:** Establish a single source of truth for typography across `jatayu-frontend-main` using layered CSS tokens, centralized responsive rules, utility classes, and a polymorphic React primitive.
- **Current Implementation Scope:**
  - **Implemented:** Global foundation, semantic, and responsive tokens in `app/globals.css`; reusable `<Typography>` primitive in `components/ui/Typography.tsx`; standardized typography across **Landing / Public Website**, **Seeker**, **Expert**, and **Admin Panel**.
- **Core Principles:** Single source of truth; separation of semantic HTML (`as` prop) from visual styling (`variant` prop); larger-valid-size rule for cross-section parity; contextual styling (color, alignment, margin, truncation) kept in CSS Modules.

### 3.2 Four-Layer Typography Architecture

```mermaid
flowchart TD
  L1["Layer 1: Foundation Tokens (app/globals.css :root)<br/>--font-*, --type-*-size, --type-*-lh, --type-*-ls"]
  L2["Layer 2: Semantic Tokens (app/globals.css :root)<br/>--type-page-title-size, --type-section-title-size, etc."]
  L3["Layer 3: Responsive Rules (app/globals.css @media)<br/>Desktop >=1024px fluid clamp() | Mobile/Tablet <=1023px clamp()"]
  L4["Layer 4: Consumers<br/>components/ui/Typography.tsx & .type-* CSS utility classes"]
  L1 --> L2 --> L3 --> L4
```

### 3.3 Loaded Font Families (`app/layout.tsx`)

| Font Family | CSS Variable | Loaded Weights | Purpose |
|---|---|---|---|
| `Sora` | `--font-display` (`--font-sora`) | `500`, `600`, `700`, `800` | Display titles, page headings, section headings, card/modal titles |
| `Inter` | `--font-body` (`--font-inter`) | `400`, `500`, `600`, `700` | Body copy, subtitles, navigation, form labels, inputs, buttons, errors |
| `IBM Plex Mono` | `--font-mono` (`--font-ibm-plex-mono`) | `400`, `500`, `600`, `700` | Monospace metadata, action links, eyebrows, timers, badges |
| `Roboto` | `--font-num` (`--font-roboto`) | `400`, `500` | Numerical readouts and counters |

> **Note:** Weights `300`, `650`, and `900`, as well as unimported fonts (`Geist`, `Cinzel`, `Space Mono`, `Arial`), are not loaded and must not be used.

### 3.4 Foundation Typography Tokens (`app/globals.css`)
- **Display & Marketing:** `--type-display-size: 48px` (`1.05` / `-0.05em`), `--type-marketing-xl-size: clamp(48px, 6.95vw, 100px)` (`1` / `-0.04em`), `--type-marketing-md-size: clamp(42px, 4.86vw, 70px)` (`1` / `-0.05em`)
- **Static Headings:** `--type-h1-*` (`36px` / `1.25` / `-0.03em`), `--type-h2-*` (`24px` / `1.25` / `-0.02em`), `--type-h3-*` (`16px` / `1.35` / `-0.01em`), `--type-h4-*` (`14px` / `1.35` / `-0.01em`)
- **Body & UI:** `--type-lead-*` (`18px` / `1.5`), `--type-body-lg-*` (`16px` / `1.55`), `--type-body-*` (`14px` / `1.5`), `--type-body-sm-*` (`13px` / `1.45`), `--type-label-*` (`12px` / `1.35` / `0.03em` / `uppercase`), `--type-input-*` (`16px` / `1.5`), `--type-button-*` (`14px` / `1.2`), `--type-caption-*` (`12px` / `1.35`), `--type-helper-*` (`12px` / `1.4`), `--type-error-*` (`12px` / `1.35`), `--type-mono-*` (`12px` / `1.35` / `0.04em`), `--type-numeric-*` (`14px` / `1.3` / `-0.01em`), `--type-metric-*` (`24px` / `1.2` / `0.06em`)
- **Desktop Fluid Scale (`>=1024px`):** `--type-h1-fluid: clamp(28px, 2.639vw, 48px)`, `--type-h2-fluid: clamp(20px, 1.667vw, 32px)`, `--type-h3-fluid`, `--type-lead-fluid`, `--type-body-fluid`, `--type-body-sm-fluid`, `--type-caption-fluid`, `--type-micro-fluid`

### 3.5 Semantic Typography Variants (28 Variants)

| Variant | `.type-*` Class | Purpose | Font Family | Font Size (Desktop / `<=1023px`) | Weight | Line Height | Letter Spacing |
|---|---|---|---|---|---|---|---|
| `display` | `.type-display` | Auth/hero display | `--font-display` | `48px` (static) | `600` | `1.05` | `-0.05em` (`uppercase`) |
| `marketingXl` | `.type-marketing-xl` | Landing XL section display | `--font-display` | `clamp(48px, 6.95vw, 100px)` | `600` | `1` | `-0.04em` (`uppercase`) |
| `marketingMd` | `.type-marketing-md` | Landing MD section display | `--font-display` | `clamp(42px, 4.86vw, 70px)` | `600` | `1` | `-0.05em` (`uppercase`) |
| `dashboardGreeting` | `.type-dashboard-greeting` | Dashboard H1 greeting | `--font-display` | `clamp(28px, 2.639vw, 48px)` / `clamp(24px, 5vw, 36px)` | `600` | `1.25` | `-0.03em` |
| `pageTitle` | `.type-page-title` | App/legal page H1 | `--font-display` | `clamp(28px, 2.639vw, 48px)` / `clamp(24px, 5vw, 36px)` | `600` | `1.25` | `-0.03em` |
| `pageSubtitle` | `.type-page-subtitle` | App page subtitle | `--font-body` | `clamp(15px, 1.042vw, 20px)` / `clamp(15px, 2.2vw, 18px)` | `400` | `1.5` | `0` |
| `sectionTitle` | `.type-section-title` | Dashboard/page H2 | `--font-display` | `clamp(20px, 1.667vw, 32px)` / `clamp(18px, 3.2vw, 22px)` | `600` | `1.25` | `-0.02em` |
| `cardTitle` | `.type-card-title` | Card / compact H3 | `--font-display` | `clamp(16px, 1.25vw, 24px)` / `16px` | `600` | `1.35` | `-0.01em` |
| `modalTitle` | `.type-modal-title` | Modal H2 | `--font-display` | `24px` (static) | `600` | `1.25` | `-0.02em` |
| `actionLink` | `.type-action-link` | "See all" / "View all" | `--font-mono` | `clamp(12px, 0.833vw, 16px)` / `12px` | `500` | `1.35` | `0.04em` |
| `h1` | `.type-h1` | Static H1 (onboarding) | `--font-display` | `36px` | `600` | `1.25` | `-0.03em` |
| `h2` | `.type-h2` | Static H2 | `--font-display` | `24px` | `600` | `1.25` | `-0.02em` |
| `h3` | `.type-h3` | Static H3 | `--font-display` | `16px` | `600` | `1.35` | `-0.01em` |
| `h4` | `.type-h4` | Static H4 | `--font-display` | `14px` | `600` | `1.35` | `-0.01em` |
| `lead` | `.type-lead` | Onboarding lead copy | `--font-body` | `18px` | `400` | `1.5` | `0` |
| `bodyLg` | `.type-body-lg` | Editorial / Landing body | `--font-body` | `16px` | `400` | `1.55` | `0` |
| `body` | `.type-body` | Primary app body copy | `--font-body` | `14px` | `400` | `1.5` | `0` |
| `bodySm` | `.type-body-sm` | Secondary body copy | `--font-body` | `13px` | `400` | `1.45` | `0` |
| `navigation` | `.type-navigation` | Sidebar/nav links | `--font-body` | `14px` | `500` | `1.35` | `0` |
| `label` | `.type-label` | Form labels | `--font-body` | `12px` (`uppercase`) | `600` | `1.35` | `0.03em` |
| `input` | `.type-input` | Inputs & textareas | `--font-body` | `16px` (iOS zoom-safe) | `400` | `1.5` | `0` |
| `button` | `.type-button` | UI buttons | `--font-body` | `14px` | `600` | `1.2` | `0` |
| `caption` | `.type-caption` | Captions & pills | `--font-body` | `12px` | `500` | `1.35` | `0` |
| `helper` | `.type-helper` | Form hints | `--font-body` | `12px` | `400` | `1.4` | `0` |
| `error` | `.type-error` | Validation errors | `--font-body` | `12px` | `500` | `1.35` | `0` |
| `mono` | `.type-mono` | Monospace metadata | `--font-mono` | `12px` | `500` | `1.35` | `0.04em` |
| `numeric` | `.type-numeric` | Numeric counters | `--font-num` | `14px` | `600` | `1.3` | `-0.01em` |
| `metric` | `.type-metric` | Prominent countdown / KPI metric | `--font-mono` | `24px` | `700` | `1.2` | `0.06em` |

### 3.6 Responsive Typography System (Static Calculated Sizes)
Breakpoints in `app/globals.css`: Desktop default (`>= 1024px`) and Tablet/Mobile (`@media (max-width: 1023px)`).

| Role | 1920px | 1440px | 1152px | 1024px | 1023px | 768px | 480px | 375px |
|---|---|---|---|---|---|---|---|---|
| `pageTitle` / `dashboardGreeting` | `48px` | `38px` | `30.4px` | `28px` | `36px` | `36px` | `24px` | `24px` |
| `pageSubtitle` | `20px` | `15px` | `15px` | `15px` | `18px` | `16.9px` | `15px` | `15px` |
| `sectionTitle` | `32px` | `24px` | `20px` | `20px` | `22px` | `22px` | `18px` | `18px` |
| `cardTitle` | `24px` | `18px` | `16px` | `16px` | `16px` | `16px` | `16px` | `16px` |
| `actionLink` | `16px` | `12px` | `12px` | `12px` | `12px` | `12px` | `12px` | `12px` |

> **Known Breakpoint Behavior:** `actionLink` (`12px`) and `cardTitle` (`16px`) transition seamlessly at `1023px → 1024px`. `pageTitle` (`36px → 28px`), `pageSubtitle` (`18px → 15px`), and `sectionTitle` (`22px → 20px`) step down at `1024px` to accommodate the `230px` desktop sidebar appearing at `>=1024px`.

### 3.7 Reusable `<Typography>` Component API (`components/ui/Typography.tsx`)
- **Server & Client Compatible:** No `"use client"` directive; renders via `createElement` with zero wrapper DOM nodes.
- **Props:** `as?: ElementType`, `variant?: TypographyVariant` (defaults to `"body"`), `className?: string`, `children?: ReactNode`, plus all native HTML & ARIA attributes for `as`. Does not expose `fontSize` or `fontWeight` override props.

```tsx
import Typography from "@/components/ui/Typography";

<Typography as="h1" variant="pageTitle" className={styles.pageTitle}>
  Dashboard
</Typography>

<Typography as="h2" variant="sectionTitle" className={styles.sectionTitle}>
  Your Activity
</Typography>

<Typography as="p" variant="body">
  Available credits for consultations
</Typography>
```

### 3.8 Global Utility Classes (`.type-*`)
Use `<Typography>` for headings, paragraphs, labels, and text blocks; use `.type-*` utility classes directly on native controls (`<input className="type-input ...">`, `<button className="type-button ...">`, `<Link className="type-action-link ...">`, `<td>`); or reference `--type-*` CSS variables inside CSS Modules. All three mechanisms consume the same `app/globals.css` definitions.

### 3.9 Component-Level Styling Rules
- **Allowed locally in CSS Modules:** `color`, `text-align`, `margin`, `padding`, `position`, `grid-column`, `white-space`, `overflow`, `text-overflow`, `overflow-wrap`.
- **Must remain centralized:** `font-family`, `font-size`, `font-weight`, `line-height`, `letter-spacing`, and fluid `clamp()` expressions for shared roles.
- **Correct:** `<Typography as="h1" variant="pageTitle" className={styles.pageTitle}>` where `.pageTitle` only sets `margin` and `color`.
- **Incorrect:** Adding `font-size: 32px; font-weight: 700;` inside `.pageTitle` in a CSS Module.

### 3.10 Cross-Section Consistency Rules
Equivalent roles across Seeker, Expert, and future sections must consume the same semantic variant so effective typography is identical at every viewport dimension. When unifying mismatched sizes, prefer the larger valid size unless a documented hierarchy or layout constraint requires otherwise.

### 3.11 Usage Guidelines for Future Pages
When building a new page, dashboard, card, modal, form, table, or sidebar:
1. Map each text element to an existing `TypographyVariant` (`pageTitle`, `sectionTitle`, `cardTitle`, `modalTitle`, `body`, `label`, `input`, `error`, `numeric`, `actionLink`).
2. Keep semantic HTML (`h1` → `h2` → `h3`) independent from visual styling via `as` + `variant`.
3. Only add a new `--type-*` token and `.type-*` class in `app/globals.css` if no existing variant covers the role.

### 3.12 Admin Panel Typography Implementation (`components/admin/`, `app/admin/`)
The Admin panel consumes the global typography architecture without introducing a separate token system:
1. **Shell Token Aliasing (`AdminShell.module.css`):** At `@media (min-width: 1024px)`, `--admin-text-xs` through `--admin-text-2xl` alias directly to `--type-caption-fluid`, `--type-body-sm-fluid`, `--type-body-fluid`, `--type-lead-fluid`, `--type-card-title-size`, `--type-section-title-size`, and `--type-page-title-size`. Sidebar labels, navigation links, badges, and profile metadata consume `--type-label-size`, `--type-navigation-size`, `--type-caption-size`, `--type-body-size`, and `--type-body-sm-size`.
2. **Page & Section Hierarchy:** All primary Admin page headings (`.pageTitle`, `UserManagement.module.css` `.title`) consume `--font-display` (`Sora`), `font-weight: 600`, `--type-page-title-size`, `--type-h1-lh`, and `--type-h1-ls`. Page subtitles consume `--type-page-subtitle-size` and `--type-page-subtitle-lh`. Section and card headings consume `--type-section-title-size` and `--type-card-title-size`.
3. **Data Tables:** Admin tables (`ExpertApplications`, `AdminSessions`, `AdminDisputesPanel`, `UserManagement`, `AdminSupportList`) consume `--type-label-size` (`12px`) for `<th>` and `--type-body-size` (`14px`) / `--admin-text-base` for `<td>`, preserving compact table density and route-specific `overflow-x: auto` horizontal scrolling.
4. **Modals, Settings & User Sub-Views:** `AdminIdleWarningModal`, `UserProfileDetail`, `SuspendConfirmModal`, `ApproveConfirmModal`, `RejectConfirmModal`, `HoldConfirmModal`, `DropoutFollowUpModal`, `SectionDecisionControl`, Settings panels, and User profile sub-views consume `<Typography>` (`metric`, `helper`, `sectionTitle`, `body`, `caption`) and `.type-*` utility classes (`type-body`, `type-body-sm`, `type-label`, `type-caption`, `type-helper`, `type-error`, `type-mono`, `type-action-link`).
5. **Auth Exception:** `AdminLogin.tsx` and `AdminLoginLeftPanel.tsx` remain visually intact.

### 3.13 Known Issues, Legacy Aliases & Intentional Exceptions
- **Legacy Aliases:** `--seeker-text-*` (in `SeekerShell.module.css` and `ExpertShell.module.css`), `--exp-m-title` / `--exp-m-h2` / `--exp-m-body` (in `ExpertShell.module.css`), and `--admin-text-*` at desktop `>=1024px` (in `AdminShell.module.css`) are aliased to `--type-*` tokens for backward compatibility with subcomponents; `--exp-m-label`, `--exp-m-mono`, and mobile `<=1023px` `--admin-text-*` clamps remain scoped responsive helpers.
- **Intentional Exceptions:** Compact `<PrimaryButton>` overrides in `ActiveRoom.module.css` and `ExpertActiveRoom.module.css` retain `!important` to override `.btn` defaults; SVG chart axis labels (`10px`) in `ExpertReviews.tsx` and onboarding `.charCounter` (`11px`) remain compact; `ExpertAchievements` and `ExpertAvailabilityPage` retain `text-transform: uppercase` on `.pageTitle`.
- **Pending Verification:** Manual browser DevTools and responsive viewport verification across `320px`–`1920px` (including the `1023px → 1024px` sidebar layout transition) is pending.

### 3.14 Maintenance Rules
Reuse existing variants; never introduce arbitrary `px`/`rem` sizes, unloaded font weights, or duplicate `clamp()` rules; keep semantic HTML independent of visual variants; and update `DESIGN.md` whenever `app/globals.css` or `Typography.tsx` changes.

---

## 4. Component Stylings

### Buttons & Interactive CTAs
- **Primary Action (Continue / Submit):**
  - **Shape:** Pill-shaped (`border-radius: 999px` / `30px`) or angled architectural button.
  - **Fill:** Solid Pomegranate (`#E53B17`) with white bold text (`font-family: var(--font-display)`).
  - **Shadow:** Warm diffused glow (`0 7px 18px color-mix(in srgb, #E53B17 25%, transparent)`).
  - **Hover:** Slight vertical lift (`transform: translateY(-1px)`), darkening to Thunderbird (`#D63614`).
- **Secondary / Outline Action:**
  - **Shape:** Pill-shaped (`border-radius: 999px`).
  - **Fill:** Crisp White (`#FFFFFF`) with Mercury border (`1px solid #E6E6E6`) and Ink text.
- **Tertiary Minimalist CTA:**
  - **Typography:** Capslock, Orange Pomegranate (`#E53B17`), `font-family: var(--font-display)`, `letter-spacing: 0.05em`.
  - **Adornments:** Trailing directional arrows (`ArrowRight`).

### Cards & Containers
- **Signature Chamfered KPI Cards:**
  - **Geometry:** Custom multi-point angled chamfer (`clip-path: polygon(...)`) with beveled top-left and right corners.
  - **Surface:** Pure White (`#FFFFFF`) with 1px Mercury outline (`#E6E6E6`).
  - **Hover:** Subtly shifts to Seashell (`#F1F1F1`) with border depth.
- **Standard Dashboard Cards:**
  - **Geometry:** Smoothly rounded corners (`border-radius: 14px`).
  - **Surface:** Pure White (`#FFFFFF`) with 1px Mercury border and optional soft drop shadow (`0 1px 3px rgba(0,0,0,0.04)`).
- **Angled Header / Footer Poly-Banners:**
  - **Header Clip-Path:** `polygon(0% 25%, 4% 0%, 96% 0%, 100% 25%, 100% 100%, 0% 100%)`.
  - **Footer Clip-Path:** `polygon(0% 0%, 100% 0%, 100% 70%, 96% 100%, 4% 100%, 0% 70%)`.
  - **Fill:** Dark Midnight Ink (`#080A10` / `#0B0D14`) with crisp uppercase monospace labels and dotted separator rules.

### Inputs & Forms
- **Text Inputs & Textareas:**
  - **Border:** 1px solid Mercury (`#E2E8F0`), rectangular or subtly rounded (`6px`–`8px`).
  - **Background:** Clean White (`#FFFFFF`) or Crisp Seashell (`#F8FAFC`).
  - **Focus State:** Pomegranate highlight stroke (`border-color: #E53B17`) with 2px soft outer glow (`box-shadow: 0 0 0 2px rgba(229, 59, 23, 0.12)`).
- **Time Picker & Pickers:**
  - **Material UI Theme Integration:** Native `#0B0D14` primary ink palette, `#E53B17` focus accents, zero-radius or subtle 4px corner radii.

### Chat & Live Video Overlays
- **Seeker Outgoing Bubbles:**
  - **Fill:** Light Pomegranate Mist (`color-mix(in srgb, #E53B17 8%, #FFFFFF)` / `#FFF5F2`).
  - **Border:** Warm peach stroke (`1px solid color-mix(in srgb, #E53B17 22%, #E5E7EB)`).
  - **Corners:** Asymmetric conversational bubble (`border-radius: 14px 0px 14px 0px`).
- **Expert Incoming Bubbles:**
  - **Fill:** Slate Seashell (`#F1F5F9`), `border: 1px solid #E2E8F0`, `border-radius: 0px 14px 0px 14px`.
- **System Announcement Bubbles:**
  - **Fill:** Pure White (`#FFFFFF`), `border: 1px solid #E2E8F0`, with dark system shield avatar badge.

---

## 5. Layout Principles & Grid System

- **Max Width:** `1440px` (`--maxw: 1440px`) centered on desktop with `24px` gutter padding (`--pad: 24px`).
- **Grid Architecture:** 4-Column Core Grid (`--grid-cols: 4`, `--grid-col: 348px`), adapting to 2 columns on tablets and 1 column on mobile.
- **Vertical Rhythm:** Modular spacing system using `4px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`, and `64px`.
- **Rule Lines & Separators:**
  - Thin 1px rule lines (`color-mix(in srgb, var(--ink) 14%, transparent)`).
  - Decorative diamond separators featuring centered `✦` four-point star glyphs on white pill backdrops.
- **Layering & Depth:**
  - Backdrops use rich dark blur glassmorphism (`backdrop-filter: blur(8px)` with `rgba(8, 10, 16, 0.88)`).
  - Modals and floating sheets utilize high-elevation smooth shadows (`box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5)`).

---

## 6. Admin Finance & Payouts Module

- **Routes & Navigation (`components/admin/AdminShell.tsx`, `lib/adminDashboard.ts`):**
  - Expandable `Finance & Payouts` parent link (`/admin/finance`) with an independent chevron toggle (`aria-expanded`) and three child routes: `Refund Management` (`/admin/finance/refunds`), `Payment Transactions` (`/admin/finance/transactions`), and `Payout Management` (`/admin/finance/payouts`).
  - Desktop (`>=1024px`) supports hover discovery when expanded; tablet and mobile (`<=1023.98px`) use tap-based expansion and close the mobile drawer on navigation.
- **Reusable Finance Primitives (`components/admin/finance/shared/`):**
  - **Metric Cards (`FinanceMetricGrid`):** Reuses `<ChamferCardBorder variant="trust" />`, adapting 6/5-column desktop grids down to 3 columns (`<=1279px`), 2 columns (`<=767px`), and 1 column (`<=479px`).
  - **Typography Usage:** Uses `<Typography>` and `.type-*` utility classes exclusively (`pageTitle`, `pageSubtitle`, `sectionTitle`, `cardTitle`, `modalTitle`, `metric`, `numeric`, `label`, `button`, `body`, `bodySm`, `caption`, `mono`, `actionLink`).
  - **Status Badges (`FinanceStatusBadge`):** Distinct semantic tones (`success`, `warning`, `danger`, `info`, `purple`, `neutral`, `dark`) with explicit text labels and optional status dots so status is never conveyed by colour alone.
  - **Tables & Modals:** Controlled `overflow-x: auto` table containers prevent full-page horizontal scroll; `FinanceModal` and `FinanceConfirmationModal` use portal rendering, `Escape`-key dismissal, and body scroll locking.
  - **Date Range Calendar (`components/ui/DateRangeCalendar.tsx`):** Reusable single-month popover calendar supporting arbitrary single-day, multi-day, multi-month, and cross-year ranges with Apply/Cancel/Reset controls and responsive mobile centering.
  - **Cursor-Based Desktop Sidebar (`hooks/useAutoHideSidebar.ts`):** Enabled exclusively on `@media (min-width: 1024px) and (hover: hover) and (pointer: fine)` across `AdminShell`, `SeekerShell`, and `ExpertShell`. Remains permanently visible in flex layout as a collapsed icon rail (`--admin-sidebar-collapsed-w` / `--seeker-sidebar-collapsed-w`), expands smoothly on pointer hover or keyboard focus so main content adjusts fluidly, collapses after `220ms` on cursor exit, integrates with the manual toggle button via a single source of truth, and leaves touch/mobile drawers unchanged.

