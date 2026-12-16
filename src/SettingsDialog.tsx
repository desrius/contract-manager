import { useEffect, useRef, useState, type FormEvent } from "react";
import { authClient } from "./auth";
import type { Settings } from "./types";

export function SettingsDialog({ initial, onClose }: { initial: Settings; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => dialog.current?.showModal(), []);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    const response = await authClient.authenticatedFetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value)
    });
    setSaving(false);
    if (!response.ok) {
      setMessage("Einstellungen konnten nicht gespeichert werden.");
      return;
    }
    setMessage("Gespeichert.");
    window.setTimeout(onClose, 650);
  }

  return (
    <dialog ref={dialog} className="settings-dialog" onCancel={onClose} onClose={onClose}>
      <form onSubmit={save}>
        <header className="dialog-header">
          <div><p className="eyebrow">Persönlich</p><h2>Erinnerungen</h2></div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Schließen">×</button>
        </header>
        <div className="dialog-body">
          <label><span>E-Mail für Erinnerungen</span><input required type="email" value={value.reminderEmail} onChange={(event) => setValue({ ...value, reminderEmail: event.target.value })} /></label>
          <label><span>Zeitzone</span><select value={value.timezone} onChange={(event) => setValue({ ...value, timezone: event.target.value })}><option value="Europe/Berlin">Deutschland</option><option value="Europe/Vienna">Österreich</option><option value="Europe/Zurich">Schweiz</option></select></label>
          <label className="toggle-card"><div><strong>E-Mail-Erinnerungen</strong><span>Alle fristbezogenen Hinweise aktivieren oder pausieren.</span></div><span className="switch"><input type="checkbox" checked={value.remindersEnabled} onChange={(event) => setValue({ ...value, remindersEnabled: event.target.checked })} /><span /></span></label>
          <p className="form-help">Zusätzliche Abstände stellst du direkt am jeweiligen Vertrag ein.</p>
          {message && <div className={message === "Gespeichert." ? "alert success" : "alert error"}>{message}</div>}
        </div>
        <footer className="dialog-footer"><span /><div><button className="button ghost" type="button" onClick={onClose}>Abbrechen</button><button className="button primary" type="submit" disabled={saving}>{saving ? "Speichert …" : "Einstellungen speichern"}</button></div></footer>
      </form>
    </dialog>
  );
}

