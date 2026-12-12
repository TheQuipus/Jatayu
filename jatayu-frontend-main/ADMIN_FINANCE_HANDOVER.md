# Admin Finance & Payouts Module — Implementation Handover

## 1. Implemented Routes

| Route | Screen | File |
|---|---|---|
| `/admin/finance` | Finance & Payouts Overview | `app/admin/(app)/finance/page.tsx` |
| `/admin/finance/refunds` | Refund Management | `app/admin/(app)/finance/refunds/page.tsx` |
| `/admin/finance/transactions` | Payment Transactions | `app/admin/(app)/finance/transactions/page.tsx` |
| `/admin/finance/payouts` | Payout Management | `app/admin/(app)/finance/payouts/page.tsx` |

## 2. Component Architecture

- **Types & Formatting:**
  - `components/admin/finance/types/finance.ts` — Separate types for `RefundStatus`, `TransactionStatus`, `SettlementStatus`, `ReconciliationStatus`, and `PayoutBatchStatus`. All monetary values are stored in integer paise (`amountPaise`).
  - `components/admin/finance/utils/formatters.ts` — `formatExactInrFromPaise`, `formatCompactInrFromPaise` (reused from `lib/adminDashboard.ts`), and `exportMockFinanceCsv` (prepends mock-data disclaimer).
- **Mock Dataset:**
  - `components/admin/finance/data/mockFinanceData.ts` — Centralized illustrative datasets shared across Overview, Refunds, Transactions, and Payouts.
- **Shared UI Components (`components/admin/finance/shared/`):**
  - `FinancePageHeader.tsx`, `FinanceMetricGrid.tsx`, `FinanceStatusBadge.tsx`, `FinanceAlertBanner.tsx`, `FinanceTabs.tsx`, `FinanceFilterBar.tsx`, `FinancePagination.tsx`, `FinanceModal.tsx`, `FinanceCharts.tsx`, `FinanceShared.module.css`.
- **Screen Components:**
  - `components/admin/finance/overview/FinanceOverview.tsx`
  - `components/admin/finance/refunds/RefundManagement.tsx`
  - `components/admin/finance/transactions/PaymentTransactions.tsx`
  - `components/admin/finance/payouts/PayoutManagement.tsx`

## 3. Existing Components & Tokens Reused

- `Typography` (`components/ui/Typography.tsx`) and `.type-*` classes (`app/globals.css`)
- `ChamferCardBorder` (`components/ui/ChamferCardBorder.tsx`)
- `DropdownFilter` (`components/ui/DropdownFilter.tsx`)
- `AdminShell` (`components/admin/AdminShell.tsx`)
- `formatCompactInrFromPaise` (`lib/adminDashboard.ts`)
- `lucide-react` icons

## 4. Mock Data & Remaining Backend Integration

- **Current Status:** All four screens run on typed, centralized mock data (`mockFinanceData.ts`). No real payment gateway calls, refunds, payouts, or ledger mutations are executed.
- **Backend Integration Path:** Replace the static imports in each screen with typed API hooks/fetchers under `lib/` (e.g., `lib/adminFinanceApi.ts`) matching the interfaces in `types/finance.ts`. Wire the review/approval/reconcile confirmation callbacks to backend endpoints with idempotency keys.

## 5. Manual Verification Checklist

- [ ] Navigate to `/admin/finance`, `/admin/finance/refunds`, `/admin/finance/transactions`, and `/admin/finance/payouts` directly and via sidebar links.
- [ ] Verify `Finance & Payouts` parent link navigates to `/admin/finance` and expands submenu; verify chevron toggles independently without navigating.
- [ ] Verify desktop hover discovery, collapsed sidebar behavior, and mobile/tablet tap expansion + drawer close on navigation.
- [ ] Verify responsive metric grids, stacked charts on narrower viewports, horizontal table scrolling without page overflow, and modal keyboard (`Escape`) dismissal.
- [ ] Confirm existing Admin pages (`Dashboard`, `Applications`, `Users`, `Sessions`, `Support`, `Settings`) remain unaffected.
