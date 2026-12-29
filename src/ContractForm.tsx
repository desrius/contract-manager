import { useEffect, useRef, useState, type FormEvent } from "react";
import { billingLabels, fileSize, formatDate } from "./format";
import {
  billingCycles,
  categories,
  defaultContract,
  statuses,
  type Contract,
  type ContractDocument,
  type ContractInput
} from "./types";
import { authClient } from "./auth";

type Props = {
  contract: Contract | null;
  onClose: () => void;
  onSaved: (contract: Contract) => void;
  onDeleted?: (id: string) => void;
  onShare?: (contract: Contract) => void;
};

const reminderOptions = [60, 30, 14, 7, 3, 1, 0];

function NumberField({
  value,
  onValueChange,
  min,
  max,
  nullable = false,
  ...props
}: {
  value: number | null;
  onValueChange: (value: number | null) => void;
  min?: number;
  max?: number;
  nullable?: boolean;
  required?: boolean;
  placeholder?: string;
}) {
  const format = (next: number | null) => next === null || next === 0 ? "" : String(next).replace(".", ",");
  const [draft, setDraft] = useState(format(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setDraft(format(value));
  }, [value]);

  return (
    <input
      {...props}
      type="text"
      inputMode="decimal"
      pattern="[0-9]*[.,]?[0-9]*"
      value={draft}
      onFocus={() => { focused.current = true; }}
      onBlur={() => {
        focused.current = false;
        let next = draft === "" ? (nullable ? null : 0) : Number(draft.replace(",", "."));
        if (next !== null && Number.isFinite(next)) {
          if (min !== undefined) next = Math.max(min, next);
          if (max !== undefined) next = Math.min(max, next);
          onValueChange(next);
          setDraft(format(next));
        } else {
          onValueChange(nullable ? null : 0);
          setDraft("");
        }
      }}
      onChange={(event) => {
        const next = event.target.value;
        if (next !== "" && !/^\d*(?:[.,]\d*)?$/.test(next)) return;
        setDraft(next);
        const parsed = Number(next.replace(",", "."));
        if (next === "") onValueChange(nullable ? null : 0);
        else if (Number.isFinite(parsed)) onValueChange(parsed);
      }}
    />
  );
}

export function ContractForm({ contract, onClose, onSaved, onDeleted, onShare }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState<ContractInput>(contract ?? defaultContract());
  const [documents, setDocuments] = useState<ContractDocument[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const canEdit = !contract || contract.accessRole !== "viewer";
  const isOwner = !contract || contract.accessRole === "owner";

  useEffect(() => {
    dialog.current?.showModal();
    if (!contract) return;
    void authClient.authenticatedFetch(`/api/contracts/${contract.id}/documents`)
      .then(async (response) => {
        if (!response.ok) throw new Error("Dokumente konnten nicht geladen werden.");
        const payload = await response.json() as { documents: ContractDocument[] };
        setDocuments(payload.documents);
      })
      .catch((loadError: Error) => setError(loadError.message));
  }, [contract]);

  function update<K extends keyof ContractInput>(key: K, next: ContractInput[K]) {
    setValue((current) => ({ ...current, [key]: next }));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const response = await authClient.authenticatedFetch(
        contract ? `/api/contracts/${contract.id}` : "/api/contracts",
        {
          method: contract ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(value)
        }
      );
      const payload = await response.json() as { contract?: Contract; error?: string };
      if (!response.ok || !payload.contract) throw new Error(payload.error || "Vertrag konnte nicht gespeichert werden.");
      onSaved(payload.contract);
      onClose();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Speichern fehlgeschlagen.");
    } finally {
      setSaving(false);
    }
  }

  async function removeContract() {
    if (!contract || !window.confirm(`„${contract.title}“ und alle Dokumente endgültig löschen?`)) return;
    const response = await authClient.authenticatedFetch(`/api/contracts/${contract.id}`, { method: "DELETE" });
    if (!response.ok) {
      setError("Vertrag konnte nicht gelöscht werden.");
      return;
    }
    onDeleted?.(contract.id);
    onClose();
  }

  async function upload(file: File) {
    if (!contract) return;
    setUploading(true);
    setError("");
    const body = new FormData();
    body.set("file", file);
    try {
      const response = await authClient.authenticatedFetch(`/api/contracts/${contract.id}/documents`, {
        method: "POST",
        body
      });
      const payload = await response.json() as { document?: ContractDocument; error?: string };
      if (!response.ok || !payload.document) throw new Error(payload.error || "Datei konnte nicht hochgeladen werden.");
      setDocuments((current) => [payload.document!, ...current]);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Upload fehlgeschlagen.");
    } finally {
      setUploading(false);
    }
  }

  async function openDocument(document: ContractDocument) {
    const response = await authClient.authenticatedFetch(`/api/documents/${document.id}`);
    if (!response.ok) {
      setError("Dokument konnte nicht geöffnet werden.");
      return;
    }
    const url = URL.createObjectURL(await response.blob());
    window.open(url, "_blank", "noopener,noreferrer");
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function removeDocument(id: string) {
    const response = await authClient.authenticatedFetch(`/api/documents/${id}`, { method: "DELETE" });
    if (!response.ok) {
      setError("Dokument konnte nicht gelöscht werden.");
      return;
    }
    setDocuments((current) => current.filter((document) => document.id !== id));
  }

  return (
    <dialog ref={dialog} className="contract-dialog" onCancel={onClose} onClose={onClose}>
      <form onSubmit={save}>
        <header className="dialog-header">
          <div>
            <p className="eyebrow">{contract
              ? contract.accessRole === "viewer" ? "Geteilter Vertrag · Nur ansehen" : "Vertrag bearbeiten"
              : "Neuer Vertrag"}</p>
            <h2>{contract?.title || "Alles Wichtige festhalten"}</h2>
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Schließen">×</button>
        </header>

        <div className="dialog-scroll">
          {error && <div className="alert error" role="alert">{error}</div>}
          <fieldset className="contract-fields" disabled={!canEdit}>
          <section className="form-section">
            <h3>Grunddaten</h3>
            <div className="form-grid">
              <label className="wide"><span>Bezeichnung</span><input required maxLength={160} value={value.title} onChange={(event) => update("title", event.target.value)} placeholder="z. B. Privathaftpflicht" /></label>
              <label><span>Anbieter</span><input required maxLength={160} value={value.provider} onChange={(event) => update("provider", event.target.value)} placeholder="Vertragspartner" /></label>
              <label><span>Vertragsnummer</span><input maxLength={160} value={value.contractNumber} onChange={(event) => update("contractNumber", event.target.value)} placeholder="Optional" /></label>
              <label><span>Kategorie</span><select value={value.category} onChange={(event) => update("category", event.target.value as ContractInput["category"])}>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>
              <label><span>Status</span><select value={value.status} onChange={(event) => update("status", event.target.value as ContractInput["status"])}>{statuses.map((status) => <option key={status} value={status}>{status === "active" ? "Aktiv" : status === "ending" ? "Läuft aus" : status === "cancelled" ? "Gekündigt" : "Beendet"}</option>)}</select></label>
            </div>
          </section>

          <section className="form-section">
            <h3>Kosten & Zahlung</h3>
            <div className="form-grid">
              <label><span>Betrag</span><NumberField required min={0} value={value.amount} onValueChange={(next) => update("amount", next ?? 0)} /></label>
              <label><span>Währung</span><select value={value.currency} onChange={(event) => update("currency", event.target.value)}><option>EUR</option><option>USD</option><option>GBP</option><option>CHF</option></select></label>
              <label><span>Abrechnung</span><select value={value.billingCycle} onChange={(event) => update("billingCycle", event.target.value as ContractInput["billingCycle"])}>{billingCycles.map((cycle) => <option key={cycle} value={cycle}>{billingLabels[cycle]}</option>)}</select></label>
              <label><span>Zahlungstag</span><NumberField min={1} max={31} nullable value={value.paymentDate} placeholder="Optional" onValueChange={(next) => update("paymentDate", next)} /></label>
            </div>
          </section>

          <section className="form-section">
            <h3>Laufzeit & Kündigung</h3>
            <div className="form-grid">
              <label><span>Vertragsbeginn</span><input required type="date" value={value.startDate} onChange={(event) => update("startDate", event.target.value)} /></label>
              <label><span>Ende / nächste Verlängerung</span><input type="date" value={value.endDate ?? ""} onChange={(event) => update("endDate", event.target.value || null)} /></label>
              <label><span>Kündigungsfrist (Datum)</span><input type="date" value={value.cancellationDeadline ?? ""} onChange={(event) => update("cancellationDeadline", event.target.value || null)} /></label>
              <label><span>Kündigungsfrist in Tagen</span><NumberField min={0} max={3650} value={value.noticeDays} onValueChange={(next) => update("noticeDays", next ?? 0)} /></label>
            </div>
            <label className="check-row"><input type="checkbox" checked={value.autoRenew} onChange={(event) => update("autoRenew", event.target.checked)} /><span>Automatische Verlängerung</span></label>
          </section>

          <section className="form-section">
            <div className="section-heading"><h3>Erinnerungen</h3><label className="switch"><input type="checkbox" checked={value.remindersEnabled} onChange={(event) => update("remindersEnabled", event.target.checked)} /><span /></label></div>
            <p className="form-help">Erinnerungen beziehen sich auf die Kündigungsfrist, ansonsten auf das Enddatum.</p>
            <div className="reminder-options">
              {reminderOptions.map((days) => (
                <label key={days}><input type="checkbox" checked={value.reminderDays.includes(days)} disabled={!value.remindersEnabled} onChange={(event) => update("reminderDays", event.target.checked ? [...value.reminderDays, days].sort((a, b) => b - a) : value.reminderDays.filter((item) => item !== days))} /><span>{days === 0 ? "Am selben Tag" : `${days} Tage vorher`}</span></label>
              ))}
            </div>
          </section>

          <section className="form-section">
            <h3>Notizen</h3>
            <textarea maxLength={10_000} rows={4} value={value.notes} onChange={(event) => update("notes", event.target.value)} placeholder="Leistungen, Ansprechpartner, Besonderheiten …" />
          </section>
          </fieldset>

          {contract && (
            <section className="form-section">
              <div className="section-heading">
                <h3>Dokumente</h3>
                {canEdit && <label className={`button secondary small ${uploading ? "disabled" : ""}`}>
                  {uploading ? "Lädt hoch …" : "Datei hinzufügen"}
                  <input hidden type="file" accept=".pdf,image/*,text/plain" disabled={uploading} onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void upload(file);
                    event.target.value = "";
                  }} />
                </label>}
              </div>
              <p className="form-help">PDF, Bilder oder Textdateien, maximal 10 MB.</p>
              {documents.length === 0 ? <p className="empty-inline">Noch keine Dokumente vorhanden.</p> : (
                <div className="document-list">
                  {documents.map((document) => (
                    <div className="document-row" key={document.id}>
                      <div><strong>{document.fileName}</strong><span>{fileSize(document.size)} · {formatDate(document.createdAt.slice(0, 10))}</span></div>
                      <div className="document-actions">
                        <button type="button" className="button ghost small" onClick={() => void openDocument(document)}>Öffnen</button>
                        {canEdit && <button type="button" className="icon-button danger-icon" aria-label={`${document.fileName} löschen`} onClick={() => void removeDocument(document.id)}>×</button>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>

        <footer className="dialog-footer">
          <div className="dialog-footer-leading">
            {contract && isOwner && <button className="button danger-button" type="button" onClick={() => void removeContract()}>Löschen</button>}
            {contract && isOwner && onShare && <button className="button secondary" type="button" onClick={() => onShare(contract)}>Teilen</button>}
          </div>
          <div>
            <button className="button ghost" type="button" onClick={onClose}>{canEdit ? "Abbrechen" : "Schließen"}</button>
            {canEdit && <button className="button primary" type="submit" disabled={saving}>{saving ? "Speichert …" : "Vertrag speichern"}</button>}
          </div>
        </footer>
      </form>
    </dialog>
  );
}

