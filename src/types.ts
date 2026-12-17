export const categories = [
  "Versicherung",
  "Energie",
  "Mobilfunk & Internet",
  "Wohnen",
  "Finanzen",
  "Abonnement",
  "Fitness & Gesundheit",
  "Arbeit",
  "Sonstiges"
] as const;

export const statuses = ["active", "ending", "cancelled", "expired"] as const;
export const billingCycles = ["monthly", "quarterly", "yearly", "once"] as const;

export type ContractCategory = (typeof categories)[number];
export type ContractStatus = (typeof statuses)[number];
export type BillingCycle = (typeof billingCycles)[number];
export type ContractAccessRole = "owner" | "editor" | "viewer";
export type ContractShareRole = Exclude<ContractAccessRole, "owner">;

export type Contract = {
  id: string;
  title: string;
  provider: string;
  category: ContractCategory;
  status: ContractStatus;
  contractNumber: string;
  amount: number;
  currency: string;
  billingCycle: BillingCycle;
  startDate: string;
  endDate: string | null;
  cancellationDeadline: string | null;
  noticeDays: number;
  autoRenew: boolean;
  paymentDate: number | null;
  notes: string;
  reminderDays: number[];
  remindersEnabled: boolean;
  accessRole: ContractAccessRole;
  ownerName: string;
  ownerEmail: string;
  createdAt: string;
  updatedAt: string;
};

export type ContractInput = Omit<
  Contract,
  "id" | "accessRole" | "ownerName" | "ownerEmail" | "createdAt" | "updatedAt"
>;

export type ContractDocument = {
  id: string;
  fileName: string;
  contentType: string;
  size: number;
  createdAt: string;
};

export type Settings = {
  reminderEmail: string;
  remindersEnabled: boolean;
  timezone: string;
};

export type ContractShare = {
  id: string;
  contractId: string | null;
  email: string;
  role: ContractShareRole;
  status: "pending" | "accepted";
  createdAt: string;
  shareUrl: string;
};

export type IncomingInvitation = {
  id: string;
  contractId: string | null;
  contractTitle: string | null;
  ownerName: string;
  ownerEmail: string;
  role: ContractShareRole;
  createdAt: string;
  expiresAt: string;
};

export type Summary = {
  active: number;
  monthly: number;
  yearly: number;
  upcoming: number;
  nextDeadline: Contract | null;
};

export const defaultContract = (): ContractInput => ({
  title: "",
  provider: "",
  category: "Sonstiges",
  status: "active",
  contractNumber: "",
  amount: 0,
  currency: "EUR",
  billingCycle: "monthly",
  startDate: new Date().toISOString().slice(0, 10),
  endDate: null,
  cancellationDeadline: null,
  noticeDays: 0,
  autoRenew: true,
  paymentDate: null,
  notes: "",
  reminderDays: [30, 14, 7, 1],
  remindersEnabled: true
});

