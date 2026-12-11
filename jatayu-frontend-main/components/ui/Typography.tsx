import { createElement, type ComponentPropsWithoutRef, type ElementType, type ReactNode } from "react";

export type TypographyVariant =
  | "display"
  | "dashboardGreeting"
  | "pageTitle"
  | "pageSubtitle"
  | "sectionTitle"
  | "cardTitle"
  | "modalTitle"
  | "h1"
  | "h2"
  | "h3"
  | "h4"
  | "lead"
  | "bodyLg"
  | "body"
  | "bodySm"
  | "navigation"
  | "label"
  | "input"
  | "button"
  | "caption"
  | "helper"
  | "error"
  | "mono"
  | "numeric"
  | "metric"
  | "actionLink"
  | "marketingXl"
  | "marketingMd";

const VARIANT_CLASS_MAP: Record<TypographyVariant, string> = {
  display: "type-display",
  dashboardGreeting: "type-dashboard-greeting",
  pageTitle: "type-page-title",
  pageSubtitle: "type-page-subtitle",
  sectionTitle: "type-section-title",
  cardTitle: "type-card-title",
  modalTitle: "type-modal-title",
  h1: "type-h1",
  h2: "type-h2",
  h3: "type-h3",
  h4: "type-h4",
  lead: "type-lead",
  bodyLg: "type-body-lg",
  body: "type-body",
  bodySm: "type-body-sm",
  navigation: "type-navigation",
  label: "type-label",
  input: "type-input",
  button: "type-button",
  caption: "type-caption",
  helper: "type-helper",
  error: "type-error",
  mono: "type-mono",
  numeric: "type-numeric",
  metric: "type-metric",
  actionLink: "type-action-link",
  marketingXl: "type-marketing-xl",
  marketingMd: "type-marketing-md",
};

const DEFAULT_ELEMENT_MAP: Record<TypographyVariant, ElementType> = {
  display: "h1",
  dashboardGreeting: "h1",
  pageTitle: "h1",
  pageSubtitle: "p",
  sectionTitle: "h2",
  cardTitle: "h3",
  modalTitle: "h2",
  h1: "h1",
  h2: "h2",
  h3: "h3",
  h4: "h4",
  lead: "p",
  bodyLg: "p",
  body: "p",
  bodySm: "p",
  navigation: "span",
  label: "label",
  input: "span",
  button: "span",
  caption: "span",
  helper: "p",
  error: "p",
  mono: "span",
  numeric: "span",
  metric: "span",
  actionLink: "span",
  marketingXl: "h2",
  marketingMd: "h2",
};

export type TypographyProps<T extends ElementType = "p"> = {
  as?: T;
  variant?: TypographyVariant;
  className?: string;
  children?: ReactNode;
} & Omit<ComponentPropsWithoutRef<T>, "as" | "variant" | "className" | "children">;

export default function Typography<T extends ElementType = "p">({
  as,
  variant = "body",
  className,
  children,
  ...rest
}: TypographyProps<T>) {
  const Component: ElementType = as ?? DEFAULT_ELEMENT_MAP[variant] ?? "p";
  const variantClass = VARIANT_CLASS_MAP[variant];
  const mergedClassName = className ? `${variantClass} ${className}` : variantClass;

  return createElement(Component, { className: mergedClassName, ...rest }, children);
}
