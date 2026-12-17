import { useEffect, useRef, useState, type FormEvent } from "react";
import { authClient } from "./auth";
import type { Contract, ContractShare, ContractShareRole } from "./types";

type Props = {
  contract: Contract | null;
  onClose: () => void;
};

export function SharingDialog({ contract, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [shares, setShares] = useState<ContractShare[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<ContractShareRole>("viewer");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    const query = contract ? `?contractId=${encodeURIComponent(contract.id)}` : "";
    const response = await authClient.authenticatedFetch(`/api/shares${query}`);
    const payload = await response.json() as { shares?: ContractShare[]; error?: string };
    if (!response.ok || !payload.shares) throw new Error(payload.error || "Freigaben konnten nicht geladen werden.");
    setShares(payload.shares);
  }

  useEffect(() => {
    dialog.current?.showModal();
    void load().catch((loadError: Error) => setError(loadError.message)).finally(() => setLoading(false));
  }, [contract]);

  async function invite(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await authClient.authenticatedFetch("/api/shares", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, role, contractId: contract?.id ?? null })
      });
      const payload = await response.json() as { share?: ContractShare; emailSent?: boolean; error?: string };
      if (!response.ok || !payload.share) throw new Error(payload.error || "Einladung konnte nicht erstellt werden.");
      setShares((current) => [payload.share!, ...current]);
      setEmail("");
      setNotice(payload.emailSent
        ? "Einladung per E-Mail versandt."
        : "Einladung erstellt. Kopiere den Link und sende ihn persönlich.");
    } catch (inviteError) {
      setError(inviteError instanceof Error ? inviteError.message : "Einladung fehlgeschlagen.");
    } finally {
      setSaving(false);
    }
  }

  async function updateRole(id: string, nextRole: ContractShareRole) {
    setError("");
    const response = await authClient.authenticatedFetch(`/api/shares/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: nextRole })
    });
    if (!response.ok) {
      setError("Berechtigung konnte nicht geändert werden.");
      return;
    }
    setShares((current) => current.map((share) => share.id === id ? { ...share, role: nextRole } : share));
  }

  async function revoke(share: ContractShare) {
    if (!window.confirm(`Freigabe für ${share.email} aufheben?`)) return;
    const response = await authClient.authenticatedFetch(`/api/shares/${share.id}`, { method: "DELETE" });
    if (!response.ok) {
      setError("Freigabe konnte nicht aufgehoben werden.");
      return;
    }
    setShares((current) => current.filter((item) => item.id !== share.id));
  }

  async function copyLink(share: ContractShare) {
    try {
      await navigator.clipboard.writeText(share.shareUrl);
      setNotice("Einladungslink kopiert.");
    } catch {
      setError("Der Link konnte nicht kopiert werden.");
    }
  }

  return (
    <dialog ref={dialog} className="sharing-dialog" onCancel={onClose} onClose={onClose}>
      <header className="dialog-header">
        <div>
          <p className="eyebrow">Zugriff verwalten</p>
          <h2>{contract ? contract.title : "Alle Verträge teilen"}</h2>
        </div>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Schließen">×</button>
      </header>

      <div className="dialog-body">
        <p className="sharing-intro">
          {contract
            ? "Nur dieser Vertrag und seine Dokumente werden mit den eingeladenen Personen geteilt."
            : "Diese Freigabe gilt für alle aktuellen und zukünftigen Verträge in deinem Konto. Neue Verträge dürfen die eingeladenen Personen nicht selbst anlegen."}
        </p>
        {error && <div className="alert error" role="alert">{error}</div>}
        {notice && <div className="alert success" role="status">{notice}</div>}

        <form className="share-invite-form" onSubmit={invite}>
          <label>
            <span>E-Mail-Adresse</span>
            <input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@beispiel.de" />
          </label>
          <label>
            <span>Berechtigung</span>
            <select value={role} onChange={(event) => setRole(event.target.value as ContractShareRole)}>
              <option value="viewer">Kann ansehen</option>
              <option value="editor">Kann bearbeiten</option>
            </select>
          </label>
          <button className="button primary" type="submit" disabled={saving}>{saving ? "Wird geteilt …" : "Einladen"}</button>
        </form>

        <section className="sharing-list">
          <h3>Personen mit Zugriff</h3>
          {loading ? <p className="empty-inline">Freigaben werden geladen …</p> : shares.length ? shares.map((share) => (
            <article className="share-person" key={share.id}>
              <div className="share-person-identity">
                <span className="share-avatar" aria-hidden="true">{share.email.slice(0, 1).toUpperCase()}</span>
                <div><strong>{share.email}</strong><small>{share.status === "pending" ? "Einladung ausstehend" : "Zugriff aktiv"}</small></div>
              </div>
              <div className="share-person-actions">
                <select aria-label={`Berechtigung für ${share.email}`} value={share.role} onChange={(event) => void updateRole(share.id, event.target.value as ContractShareRole)}>
                  <option value="viewer">Kann ansehen</option>
                  <option value="editor">Kann bearbeiten</option>
                </select>
                {share.status === "pending" && <button className="button ghost small" type="button" onClick={() => void copyLink(share)}>Link</button>}
                <button className="icon-button danger-icon" type="button" aria-label={`Freigabe für ${share.email} aufheben`} onClick={() => void revoke(share)}>×</button>
              </div>
            </article>
          )) : <p className="empty-inline">Noch niemand eingeladen.</p>}
        </section>
      </div>

      <footer className="dialog-footer">
        <p className="sharing-owner-note">Nur du als Eigentümer kannst Freigaben ändern oder den Vertrag löschen.</p>
        <button className="button ghost" type="button" onClick={onClose}>Fertig</button>
      </footer>
    </dialog>
  );
}
