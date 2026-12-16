import type { BillingCycle, ContractStatus } from "./types";

export const statusLabels: Record<ContractStatus, string> = {
  active: "Aktiv",
  ending: "Läuft aus",
  cancelled: "Gekündigt",
  expired: "Beendet"
};

export const billingLabels: Record<BillingCycle, string> = {
  monthly: "pro Monat",
  quarterly: "pro Quartal",
  yearly: "pro Jahr",
  once: "einmalig"
};

export function money(value: number, currency = "EUR") {
  return new Intl.NumberFormat("de-DE", {
    style: "currency",
    currency,
    maximumFractionDigits: 2
  }).format(value);
}

export function formatDate(value: string | null) {
  if (!value) return "Ohne Enddatum";
  return new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "UTC" })
    .format(new Date(`${value}T12:00:00Z`));
}

export function deadline(contract: { cancellationDeadline: string | null; endDate: string | null }) {
  return contract.cancellationDeadline ?? contract.endDate;
}

export function daysUntil(value: string | null) {
  if (!value) return null;
  const today = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  return Math.round((Date.parse(`${value}T00:00:00Z`) - today) / 86_400_000);
}

export function fileSize(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

