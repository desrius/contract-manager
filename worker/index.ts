import { AuthenticationError, createAuthVerifier, type AuthenticatedUser } from "@desrius/auth-server";
import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  billingCycles,
  categories,
  statuses,
  type Contract,
  type ContractAccessRole,
  type ContractDocument,
  type ContractShare,
  type ContractShareRole,
  type IncomingInvitation,
  type Settings,
  type Summary
} from "../src/types";

type Bindings = {
  DB: D1Database;
  DOCUMENTS: R2Bucket;
  ASSETS: Fetcher;
  AUTH_URL: string;
  APP_URL: string;
  REMINDER_FROM: string;
  RESEND_API_KEY?: string;
};
type Variables = { user: AuthenticatedUser };
type AppEnv = { Bindings: Bindings; Variables: Variables };

type ContractRow = {
  id: string;
  user_id: string;
  title: string;
  provider: string;
  category: string;
  status: string;
  contract_number: string;
  amount: number;
  currency: string;
  billing_cycle: string;
  start_date: string;
  end_date: string | null;
  cancellation_deadline: string | null;
  notice_days: number;
  auto_renew: number;
  payment_date: number | null;
  notes: string;
  reminder_days: string;
  reminders_enabled: number;
  created_at: string;
  updated_at: string;
};

type AccessibleContractRow = ContractRow & {
  access_role: ContractAccessRole;
  owner_name: string;
  owner_email: string;
};

type DueContractRow = ContractRow & { email: string; reminder_email: string | null; user_reminders: number | null };

const app = new Hono<AppEnv>();
const verifierCache = new Map<string, ReturnType<typeof createAuthVerifier>>();

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}, "Ungültiges Datum");

const contractSchema = z.object({
  title: z.string().trim().min(1).max(160),
  provider: z.string().trim().min(1).max(160),
  category: z.enum(categories),
  status: z.enum(statuses),
  contractNumber: z.string().trim().max(160),
  amount: z.number().finite().min(0).max(1_000_000_000),
  currency: z.enum(["EUR", "USD", "GBP", "CHF"]),
  billingCycle: z.enum(billingCycles),
  startDate: dateSchema,
  endDate: dateSchema.nullable(),
  cancellationDeadline: dateSchema.nullable(),
  noticeDays: z.number().int().min(0).max(3650),
  autoRenew: z.boolean(),
  paymentDate: z.number().int().min(1).max(31).nullable(),
  notes: z.string().max(10_000),
  reminderDays: z.array(z.number().int().min(0).max(365)).max(10),
  remindersEnabled: z.boolean()
}).superRefine((value, context) => {
  if (value.endDate && value.endDate < value.startDate) {
    context.addIssue({ code: "custom", path: ["endDate"], message: "Das Enddatum liegt vor dem Startdatum." });
  }
  if (value.cancellationDeadline && value.endDate && value.cancellationDeadline > value.endDate) {
    context.addIssue({ code: "custom", path: ["cancellationDeadline"], message: "Die Kündigungsfrist liegt nach dem Enddatum." });
  }
});

const settingsSchema = z.object({
  reminderEmail: z.email().max(320),
  remindersEnabled: z.boolean(),
  timezone: z.enum(["Europe/Berlin", "Europe/Vienna", "Europe/Zurich"])
});

const shareSchema = z.object({
  email: z.email().max(320).transform((value) => value.trim().toLowerCase()),
  role: z.enum(["viewer", "editor"]),
  contractId: z.uuid().nullable().optional()
});

const shareRoleSchema = shareSchema.pick({ role: true });

function verifierFor(authUrl: string) {
  const existing = verifierCache.get(authUrl);
  if (existing) return existing;
  const verifier = createAuthVerifier({ authUrl });
  verifierCache.set(authUrl, verifier);
  return verifier;
}

async function authenticate(c: Context<AppEnv>, next: () => Promise<void>) {
  try {
    c.set("user", await verifierFor(c.env.AUTH_URL).request(c.req.raw));
    await ensureUser(c.env.DB, c.get("user"));
    await next();
  } catch (error) {
    if (error instanceof AuthenticationError) return c.json({ error: "Nicht angemeldet." }, 401);
    console.error("Authentication failed", error);
    return c.json({ error: "Anmeldung konnte nicht geprüft werden." }, 500);
  }
}

async function ensureUser(db: D1Database, user: AuthenticatedUser) {
  await db.prepare(`
    INSERT INTO users (id, email, name)
    VALUES (?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET email = excluded.email, name = excluded.name, updated_at = CURRENT_TIMESTAMP
  `).bind(user.id, user.email, user.name).run();
}

function toContract(row: AccessibleContractRow): Contract {
  return {
    id: row.id,
    title: row.title,
    provider: row.provider,
    category: row.category as Contract["category"],
    status: row.status as Contract["status"],
    contractNumber: row.contract_number,
    amount: row.amount,
    currency: row.currency,
    billingCycle: row.billing_cycle as Contract["billingCycle"],
    startDate: row.start_date,
    endDate: row.end_date,
    cancellationDeadline: row.cancellation_deadline,
    noticeDays: row.notice_days,
    autoRenew: row.auto_renew === 1,
    paymentDate: row.payment_date,
    notes: row.notes,
    reminderDays: parseReminderDays(row.reminder_days),
    remindersEnabled: row.reminders_enabled === 1,
    accessRole: row.access_role,
    ownerName: row.owner_name,
    ownerEmail: row.owner_email,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function parseReminderDays(value: string) {
  return value.split(",").filter(Boolean).map(Number).filter(Number.isFinite);
}

function inputValues(input: z.infer<typeof contractSchema>) {
  let cancellationDeadline = input.cancellationDeadline;
  if (!cancellationDeadline && input.endDate && input.noticeDays > 0) {
    const endDate = new Date(`${input.endDate}T00:00:00Z`);
    endDate.setUTCDate(endDate.getUTCDate() - input.noticeDays);
    cancellationDeadline = endDate.toISOString().slice(0, 10);
  }
  return [
    input.title,
    input.provider,
    input.category,
    input.status,
    input.contractNumber,
    input.amount,
    input.currency,
    input.billingCycle,
    input.startDate,
    input.endDate,
    cancellationDeadline,
    input.noticeDays,
    Number(input.autoRenew),
    input.paymentDate,
    input.notes,
    input.reminderDays.join(","),
    Number(input.remindersEnabled)
  ];
}

function accessCondition() {
  return `(
    c.user_id = ?
    OR EXISTS (
      SELECT 1
      FROM contract_share_invitations i
      WHERE i.owner_id = c.user_id
        AND i.invitee_user_id = ?
        AND i.status = 'accepted'
        AND (i.contract_id IS NULL OR i.contract_id = c.id)
    )
  )`;
}

async function findAccessibleContract(
  db: D1Database,
  userId: string,
  id: string,
  requiredRole: "viewer" | "editor" | "owner" = "viewer"
) {
  const row = await db.prepare(`
    SELECT c.*, u.name AS owner_name, u.email AS owner_email,
      CASE
        WHEN c.user_id = ? THEN 'owner'
        WHEN EXISTS (
          SELECT 1 FROM contract_share_invitations i
          WHERE i.owner_id = c.user_id
            AND i.invitee_user_id = ?
            AND i.status = 'accepted'
            AND (i.contract_id IS NULL OR i.contract_id = c.id)
            AND i.role = 'editor'
        ) THEN 'editor'
        ELSE 'viewer'
      END AS access_role
    FROM contracts c
    JOIN users u ON u.id = c.user_id
    WHERE c.id = ? AND ${accessCondition()}
  `).bind(userId, userId, id, userId, userId).first<AccessibleContractRow>();
  if (!row) return null;
  const rank = { viewer: 0, editor: 1, owner: 2 };
  return rank[row.access_role] >= rank[requiredRole] ? row : null;
}

async function findOwnedContract(db: D1Database, userId: string, id: string) {
  const contract = await findAccessibleContract(db, userId, id, "owner");
  return contract;
}

function getDeadline(contract: Contract) {
  return contract.cancellationDeadline ?? contract.endDate;
}

function monthlyAmount(contract: Contract) {
  if (contract.billingCycle === "monthly") return contract.amount;
  if (contract.billingCycle === "quarterly") return contract.amount / 3;
  if (contract.billingCycle === "yearly") return contract.amount / 12;
  return 0;
}

function summarize(contracts: Contract[]): Summary {
  const today = new Date().toISOString().slice(0, 10);
  const inSixtyDays = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
  const active = contracts.filter((contract) => contract.status === "active" || contract.status === "ending");
  const upcoming = active
    .filter((contract) => {
      const deadline = getDeadline(contract);
      return deadline !== null && deadline >= today && deadline <= inSixtyDays;
    })
    .sort((left, right) => (getDeadline(left) ?? "").localeCompare(getDeadline(right) ?? ""));
  const monthly = active
    .filter((contract) => contract.currency === "EUR")
    .reduce((total, contract) => total + monthlyAmount(contract), 0);

  return {
    active: active.length,
    monthly,
    yearly: monthly * 12,
    upcoming: upcoming.length,
    nextDeadline: upcoming[0] ?? null
  };
}

async function listContracts(c: Context<AppEnv>) {
  const userId = c.get("user").id;
  const result = await c.env.DB.prepare(`
    SELECT c.*, u.name AS owner_name, u.email AS owner_email,
      CASE
        WHEN c.user_id = ? THEN 'owner'
        WHEN EXISTS (
          SELECT 1 FROM contract_share_invitations i
          WHERE i.owner_id = c.user_id
            AND i.invitee_user_id = ?
            AND i.status = 'accepted'
            AND (i.contract_id IS NULL OR i.contract_id = c.id)
            AND i.role = 'editor'
        ) THEN 'editor'
        ELSE 'viewer'
      END AS access_role
    FROM contracts c
    JOIN users u ON u.id = c.user_id
    WHERE ${accessCondition()}
    ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'ending' THEN 1 ELSE 2 END,
      COALESCE(cancellation_deadline, end_date, '9999-12-31') ASC,
      title ASC
  `).bind(userId, userId, userId, userId).all<AccessibleContractRow>();
  return result.results.map(toContract);
}

app.use("/api/*", async (c, next) => {
  if (c.req.path === "/api/health") return next();
  return authenticate(c, next);
});

app.get("/api/health", (c) => c.json({ ok: true }));

app.get("/api/contracts", async (c) => {
  const contracts = await listContracts(c);
  return c.json({ contracts });
});

app.get("/api/summary", async (c) => {
  const contracts = await listContracts(c);
  return c.json({ summary: summarize(contracts) });
});

app.post("/api/contracts", async (c) => {
  const parsed = contractSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Ungültige Vertragsdaten.", issues: z.treeifyError(parsed.error) }, 422);

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.prepare(`
    INSERT INTO contracts (
      id, user_id, title, provider, category, status, contract_number, amount, currency,
      billing_cycle, start_date, end_date, cancellation_deadline, notice_days, auto_renew,
      payment_date, notes, reminder_days, reminders_enabled, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, c.get("user").id, ...inputValues(parsed.data), now, now).run();

  const contract = await findOwnedContract(c.env.DB, c.get("user").id, id);
  return c.json({ contract: contract ? toContract(contract) : null }, 201);
});

app.put("/api/contracts/:id", async (c) => {
  const existing = await findAccessibleContract(c.env.DB, c.get("user").id, c.req.param("id"), "editor");
  if (!existing) return c.json({ error: "Vertrag nicht gefunden oder schreibgeschützt." }, 404);
  const parsed = contractSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Ungültige Vertragsdaten.", issues: z.treeifyError(parsed.error) }, 422);

  await c.env.DB.prepare(`
    UPDATE contracts SET
      title = ?, provider = ?, category = ?, status = ?, contract_number = ?, amount = ?,
      currency = ?, billing_cycle = ?, start_date = ?, end_date = ?, cancellation_deadline = ?,
      notice_days = ?, auto_renew = ?, payment_date = ?, notes = ?, reminder_days = ?,
      reminders_enabled = ?, updated_at = ?
    WHERE id = ?
  `).bind(...inputValues(parsed.data), new Date().toISOString(), existing.id).run();

  const updated = await findAccessibleContract(c.env.DB, c.get("user").id, existing.id);
  return c.json({ contract: updated ? toContract(updated) : null });
});

app.delete("/api/contracts/:id", async (c) => {
  const existing = await findOwnedContract(c.env.DB, c.get("user").id, c.req.param("id"));
  if (!existing) return c.json({ error: "Vertrag nicht gefunden." }, 404);
  const documents = await c.env.DB.prepare("SELECT r2_key FROM documents WHERE contract_id = ? AND user_id = ?")
    .bind(existing.id, c.get("user").id).all<{ r2_key: string }>();
  await Promise.all(documents.results.map((document) => c.env.DOCUMENTS.delete(document.r2_key)));
  await c.env.DB.prepare("DELETE FROM contracts WHERE id = ? AND user_id = ?")
    .bind(existing.id, c.get("user").id).run();
  return c.body(null, 204);
});

app.get("/api/contracts/:id/documents", async (c) => {
  const contract = await findAccessibleContract(c.env.DB, c.get("user").id, c.req.param("id"));
  if (!contract) return c.json({ error: "Vertrag nicht gefunden." }, 404);
  const result = await c.env.DB.prepare(`
    SELECT id, file_name, content_type, size, created_at
    FROM documents WHERE contract_id = ? ORDER BY created_at DESC
  `).bind(contract.id).all<{
    id: string; file_name: string; content_type: string; size: number; created_at: string;
  }>();
  const documents: ContractDocument[] = result.results.map((row) => ({
    id: row.id,
    fileName: row.file_name,
    contentType: row.content_type,
    size: row.size,
    createdAt: row.created_at
  }));
  return c.json({ documents });
});

app.post("/api/contracts/:id/documents", async (c) => {
  const contract = await findAccessibleContract(c.env.DB, c.get("user").id, c.req.param("id"), "editor");
  if (!contract) return c.json({ error: "Vertrag nicht gefunden oder schreibgeschützt." }, 404);
  const form = await c.req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return c.json({ error: "Keine Datei ausgewählt." }, 400);
  if (file.size > 10 * 1024 * 1024) return c.json({ error: "Die Datei ist größer als 10 MB." }, 413);
  const accepted = file.type === "application/pdf" || file.type.startsWith("image/") || file.type === "text/plain";
  if (!accepted) return c.json({ error: "Erlaubt sind PDF, Bilder und Textdateien." }, 415);

  const id = crypto.randomUUID();
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-160);
  const key = `${contract.user_id}/${contract.id}/${id}-${safeName}`;
  await c.env.DOCUMENTS.put(key, file.stream(), {
    httpMetadata: { contentType: file.type },
    customMetadata: { fileName: file.name }
  });
  try {
    await c.env.DB.prepare(`
      INSERT INTO documents (id, contract_id, user_id, file_name, content_type, size, r2_key, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, contract.id, contract.user_id, file.name.slice(0, 255), file.type, file.size, key, new Date().toISOString()).run();
  } catch (error) {
    await c.env.DOCUMENTS.delete(key);
    throw error;
  }
  return c.json({ document: {
    id, fileName: file.name, contentType: file.type, size: file.size, createdAt: new Date().toISOString()
  } }, 201);
});

app.get("/api/documents/:id", async (c) => {
  const row = await c.env.DB.prepare(`
    SELECT d.*
    FROM documents d
    JOIN contracts c ON c.id = d.contract_id
    WHERE d.id = ? AND ${accessCondition()}
  `).bind(c.req.param("id"), c.get("user").id, c.get("user").id)
    .first<{ r2_key: string; file_name: string; content_type: string }>();
  if (!row) return c.json({ error: "Dokument nicht gefunden." }, 404);
  const object = await c.env.DOCUMENTS.get(row.r2_key);
  if (!object) return c.json({ error: "Datei fehlt im Speicher." }, 404);
  const asciiFileName = row.file_name.normalize("NFKD").replace(/[^\x20-\x7E]/g, "_").replaceAll("\"", "");
  return new Response(object.body, {
    headers: {
      "Content-Type": row.content_type,
      "Content-Disposition": `inline; filename="${asciiFileName}"; filename*=UTF-8''${encodeURIComponent(row.file_name)}`
    }
  });
});

app.delete("/api/documents/:id", async (c) => {
  const row = await c.env.DB.prepare(`
    SELECT d.r2_key
    FROM documents d
    JOIN contracts c ON c.id = d.contract_id
    WHERE d.id = ?
      AND (
        c.user_id = ?
        OR EXISTS (
          SELECT 1 FROM contract_share_invitations i
          WHERE i.owner_id = c.user_id
            AND i.invitee_user_id = ?
            AND i.status = 'accepted'
            AND (i.contract_id IS NULL OR i.contract_id = c.id)
            AND i.role = 'editor'
        )
      )
  `).bind(c.req.param("id"), c.get("user").id, c.get("user").id)
    .first<{ r2_key: string }>();
  if (!row) return c.json({ error: "Dokument nicht gefunden." }, 404);
  await c.env.DOCUMENTS.delete(row.r2_key);
  await c.env.DB.prepare("DELETE FROM documents WHERE id = ?")
    .bind(c.req.param("id")).run();
  return c.body(null, 204);
});

function shareUrl(env: Bindings, id: string) {
  return `${env.APP_URL.replace(/\/+$/, "")}/?invitation=${encodeURIComponent(id)}`;
}

type ShareRow = {
  id: string;
  contract_id: string | null;
  invited_email: string;
  role: ContractShareRole;
  status: ContractShare["status"];
  created_at: string;
};

function toShare(env: Bindings, row: ShareRow): ContractShare {
  return {
    id: row.id,
    contractId: row.contract_id,
    email: row.invited_email,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    shareUrl: shareUrl(env, row.id)
  };
}

async function sendSharingInvitation(env: Bindings, ownerName: string, email: string, role: ContractShareRole, scope: string, id: string) {
  if (!env.RESEND_API_KEY) {
    console.warn("RESEND_API_KEY is missing; sharing invitation email skipped", { invitationId: id });
    return false;
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: env.REMINDER_FROM,
      to: [email],
      subject: `${ownerName} hat Verträge mit dir geteilt`,
      html: `
        <div style="font-family:Inter,Arial,sans-serif;color:#25372b;max-width:600px;margin:auto">
          <p style="text-transform:uppercase;letter-spacing:.08em;color:#597052;font-weight:700">Vertragsmanager</p>
          <h1 style="font-size:28px">Eine Freigabe wartet auf dich</h1>
          <p><strong>${escapeHtml(ownerName)}</strong> hat dir ${role === "editor" ? "Bearbeitungs" : "Ansichts"}zugriff
            auf <strong>${escapeHtml(scope)}</strong> gegeben.</p>
          <p><a href="${shareUrl(env, id)}" style="display:inline-block;background:#385c43;color:white;padding:12px 18px;border-radius:8px;text-decoration:none">Einladung ansehen</a></p>
          <p style="color:#6e766f;font-size:13px">Melde dich mit ${escapeHtml(email)} an, um die Einladung anzunehmen.</p>
        </div>`
    })
  });
  if (!response.ok) {
    console.error("Sharing invitation email was rejected", { invitationId: id, status: response.status });
    return false;
  }
  return true;
}

async function ownedShareScope(db: D1Database, userId: string, contractId: string | null) {
  if (!contractId) return { valid: true, label: "alle Verträge" };
  const contract = await db.prepare("SELECT title FROM contracts WHERE id = ? AND user_id = ?")
    .bind(contractId, userId)
    .first<{ title: string }>();
  return { valid: Boolean(contract), label: contract?.title ?? "" };
}

app.get("/api/shares", async (c) => {
  const userId = c.get("user").id;
  const requested = c.req.query("contractId");
  const contractId = requested || null;
  const scope = await ownedShareScope(c.env.DB, userId, contractId);
  if (!scope.valid) return c.json({ error: "Vertrag nicht gefunden." }, 404);
  const result = await c.env.DB.prepare(`
    SELECT id, contract_id, invited_email, role, status, created_at
    FROM contract_share_invitations
    WHERE owner_id = ?
      AND COALESCE(contract_id, '') = COALESCE(?, '')
      AND status IN ('pending', 'accepted')
    ORDER BY created_at DESC
  `).bind(userId, contractId).all<ShareRow>();
  return c.json({ shares: result.results.map((row) => toShare(c.env, row)) });
});

app.post("/api/shares", async (c) => {
  const parsed = shareSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Ungültige Freigabe.", issues: z.treeifyError(parsed.error) }, 422);
  const user = c.get("user");
  const contractId = parsed.data.contractId ?? null;
  if (parsed.data.email === user.email.trim().toLowerCase()) {
    return c.json({ error: "Du besitzt diese Verträge bereits." }, 422);
  }
  const scope = await ownedShareScope(c.env.DB, user.id, contractId);
  if (!scope.valid) return c.json({ error: "Vertrag nicht gefunden." }, 404);
  const existing = await c.env.DB.prepare(`
    SELECT id FROM contract_share_invitations
    WHERE owner_id = ?
      AND invited_email = ?
      AND COALESCE(contract_id, '') = COALESCE(?, '')
      AND status IN ('pending', 'accepted')
    LIMIT 1
  `).bind(user.id, parsed.data.email, contractId).first();
  if (existing) return c.json({ error: "Für diese E-Mail besteht bereits eine Freigabe." }, 409);

  const id = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 30 * 86_400_000).toISOString();
  await c.env.DB.prepare(`
    INSERT INTO contract_share_invitations (
      id, owner_id, contract_id, invited_email, role, status, created_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
  `).bind(id, user.id, contractId, parsed.data.email, parsed.data.role, now.toISOString(), expiresAt).run();

  const row: ShareRow = {
    id,
    contract_id: contractId,
    invited_email: parsed.data.email,
    role: parsed.data.role,
    status: "pending",
    created_at: now.toISOString()
  };
  let emailSent = false;
  try {
    emailSent = await sendSharingInvitation(c.env, user.name, parsed.data.email, parsed.data.role, scope.label, id);
  } catch (error) {
    console.error("Sharing invitation could not be sent", error, { invitationId: id });
  }
  return c.json({ share: toShare(c.env, row), emailSent }, 201);
});

app.patch("/api/shares/:id", async (c) => {
  const parsed = shareRoleSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Ungültige Rolle." }, 422);
  const result = await c.env.DB.prepare(`
    UPDATE contract_share_invitations SET role = ?
    WHERE id = ? AND owner_id = ? AND status IN ('pending', 'accepted')
  `).bind(parsed.data.role, c.req.param("id"), c.get("user").id).run();
  if (!result.meta.changes) return c.json({ error: "Freigabe nicht gefunden." }, 404);
  return c.body(null, 204);
});

app.delete("/api/shares/:id", async (c) => {
  const result = await c.env.DB.prepare(`
    UPDATE contract_share_invitations SET status = 'revoked'
    WHERE id = ? AND owner_id = ? AND status IN ('pending', 'accepted')
  `).bind(c.req.param("id"), c.get("user").id).run();
  if (!result.meta.changes) return c.json({ error: "Freigabe nicht gefunden." }, 404);
  return c.body(null, 204);
});

app.get("/api/invitations", async (c) => {
  const email = c.get("user").email.trim().toLowerCase();
  const result = await c.env.DB.prepare(`
    SELECT i.id, i.contract_id, c.title AS contract_title, u.name AS owner_name,
      u.email AS owner_email, i.role, i.created_at, i.expires_at
    FROM contract_share_invitations i
    JOIN users u ON u.id = i.owner_id
    LEFT JOIN contracts c ON c.id = i.contract_id
    WHERE i.invited_email = ?
      AND i.status = 'pending'
      AND julianday(i.expires_at) > julianday(CURRENT_TIMESTAMP)
    ORDER BY i.created_at DESC
  `).bind(email).all<{
    id: string; contract_id: string | null; contract_title: string | null; owner_name: string;
    owner_email: string; role: ContractShareRole; created_at: string; expires_at: string;
  }>();
  const invitations: IncomingInvitation[] = result.results.map((row) => ({
    id: row.id,
    contractId: row.contract_id,
    contractTitle: row.contract_title,
    ownerName: row.owner_name,
    ownerEmail: row.owner_email,
    role: row.role,
    createdAt: row.created_at,
    expiresAt: row.expires_at
  }));
  return c.json({ invitations });
});

app.post("/api/invitations/:id/accept", async (c) => {
  const user = c.get("user");
  const result = await c.env.DB.prepare(`
    UPDATE contract_share_invitations
    SET status = 'accepted', invitee_user_id = ?, accepted_at = CURRENT_TIMESTAMP
    WHERE id = ?
      AND invited_email = ?
      AND status = 'pending'
      AND julianday(expires_at) > julianday(CURRENT_TIMESTAMP)
  `).bind(user.id, c.req.param("id"), user.email.trim().toLowerCase()).run();
  if (!result.meta.changes) return c.json({ error: "Einladung nicht gefunden oder abgelaufen." }, 404);
  return c.body(null, 204);
});

app.post("/api/invitations/:id/decline", async (c) => {
  const result = await c.env.DB.prepare(`
    UPDATE contract_share_invitations SET status = 'declined'
    WHERE id = ? AND invited_email = ? AND status = 'pending'
  `).bind(c.req.param("id"), c.get("user").email.trim().toLowerCase()).run();
  if (!result.meta.changes) return c.json({ error: "Einladung nicht gefunden." }, 404);
  return c.body(null, 204);
});

app.get("/api/settings", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM user_settings WHERE user_id = ?")
    .bind(c.get("user").id).first<{ reminder_email: string; reminders_enabled: number; timezone: string }>();
  const settings: Settings = row
    ? {
        reminderEmail: row.reminder_email,
        remindersEnabled: row.reminders_enabled === 1,
        timezone: row.timezone
      }
    : {
        reminderEmail: c.get("user").email,
        remindersEnabled: true,
        timezone: "Europe/Berlin"
      };
  return c.json({ settings });
});

app.put("/api/settings", async (c) => {
  const parsed = settingsSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Ungültige Einstellungen.", issues: z.treeifyError(parsed.error) }, 422);
  await c.env.DB.prepare(`
    INSERT INTO user_settings (user_id, reminder_email, reminders_enabled, timezone, updated_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(user_id) DO UPDATE SET
      reminder_email = excluded.reminder_email,
      reminders_enabled = excluded.reminders_enabled,
      timezone = excluded.timezone,
      updated_at = CURRENT_TIMESTAMP
  `).bind(
    c.get("user").id,
    parsed.data.reminderEmail,
    Number(parsed.data.remindersEnabled),
    parsed.data.timezone
  ).run();
  return c.json({ settings: parsed.data });
});

app.notFound((c) => c.env.ASSETS.fetch(c.req.raw));

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("de-DE", { dateStyle: "long", timeZone: "Europe/Berlin" })
    .format(new Date(`${value}T12:00:00Z`));
}

async function sendReminder(env: Bindings, row: DueContractRow, daysBefore: number, targetDate: string) {
  if (!env.RESEND_API_KEY) {
    console.warn("RESEND_API_KEY is missing; reminder skipped", { contractId: row.id });
    return false;
  }
  const recipient = row.reminder_email ?? row.email;
  const contractUrl = `${env.APP_URL.replace(/\/+$/, "")}/?contract=${row.id}`;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: env.REMINDER_FROM,
      to: [recipient],
      subject: `In ${daysBefore} Tagen: ${row.title}`,
      html: `
        <div style="font-family:Inter,Arial,sans-serif;color:#25372b;max-width:600px;margin:auto">
          <p style="text-transform:uppercase;letter-spacing:.08em;color:#597052;font-weight:700">Vertragsmanager</p>
          <h1 style="font-size:28px">Kündigungsfrist im Blick behalten</h1>
          <p>Für <strong>${escapeHtml(row.title)}</strong> bei ${escapeHtml(row.provider)}
            steht am <strong>${formatDate(targetDate)}</strong> eine wichtige Frist an.</p>
          <p>Diese Erinnerung wurde ${daysBefore} Tag(e) vorher versandt.</p>
          <p><a href="${contractUrl}" style="display:inline-block;background:#385c43;color:white;padding:12px 18px;border-radius:8px;text-decoration:none">Vertrag öffnen</a></p>
          <p style="color:#6e766f;font-size:13px">Du kannst Erinnerungen jederzeit im Vertragsmanager ändern.</p>
        </div>`
    })
  });
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Resend rejected reminder for ${row.id}: ${response.status} ${details}`);
  }
  return true;
}

async function dispatchReminders(env: Bindings) {
  const today = new Date().toISOString().slice(0, 10);
  const result = await env.DB.prepare(`
    SELECT c.*, u.email, s.reminder_email, s.reminders_enabled AS user_reminders
    FROM contracts c
    JOIN users u ON u.id = c.user_id
    LEFT JOIN user_settings s ON s.user_id = c.user_id
    WHERE c.reminders_enabled = 1
      AND c.status IN ('active', 'ending')
      AND COALESCE(c.cancellation_deadline, c.end_date) IS NOT NULL
      AND COALESCE(s.reminders_enabled, 1) = 1
      AND COALESCE(c.cancellation_deadline, c.end_date) >= ?
      AND COALESCE(c.cancellation_deadline, c.end_date) <= date(?, '+365 days')
  `).bind(today, today).all<DueContractRow>();

  let sent = 0;
  for (const row of result.results) {
    const targetDate = row.cancellation_deadline ?? row.end_date;
    if (!targetDate) continue;
    const target = new Date(`${targetDate}T00:00:00Z`);
    for (const daysBefore of parseReminderDays(row.reminder_days)) {
      const expected = new Date(target.getTime() - daysBefore * 86_400_000).toISOString().slice(0, 10);
      if (expected !== today) continue;
      const existing = await env.DB.prepare(
        "SELECT 1 FROM reminder_log WHERE contract_id = ? AND target_date = ? AND days_before = ?"
      ).bind(row.id, targetDate, daysBefore).first();
      if (existing) continue;
      if (await sendReminder(env, row, daysBefore, targetDate)) {
        await env.DB.prepare(`
          INSERT INTO reminder_log (contract_id, target_date, days_before, sent_at)
          VALUES (?, ?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT DO NOTHING
        `).bind(row.id, targetDate, daysBefore).run();
        sent += 1;
      }
    }
  }
  console.info("Reminder dispatch complete", { checked: result.results.length, sent });
}

export default {
  fetch: app.fetch,
  scheduled(_controller: ScheduledController, env: Bindings, context: ExecutionContext) {
    context.waitUntil(dispatchReminders(env));
  }
} satisfies ExportedHandler<Bindings>;

