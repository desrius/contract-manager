import { AppShell } from "@desrius/app-shell";
import { useEffect, useMemo, useState } from "react";
import { authClient, useSession } from "./auth";
import { ContractForm } from "./ContractForm";
import { SettingsDialog } from "./SettingsDialog";
import { SharingDialog } from "./SharingDialog";
import { billingLabels, daysUntil, deadline, formatDate, money, statusLabels } from "./format";
import { categories, type Contract, type IncomingInvitation, type Settings, type Summary } from "./types";

const emptySummary: Summary = { active: 0, monthly: 0, yearly: 0, upcoming: 0, nextDeadline: null };

function ContractManager({ user }: { user: { name: string; email: string } }) {
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [summary, setSummary] = useState<Summary>(emptySummary);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [category, setCategory] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Contract | null | undefined>();
  const [showSettings, setShowSettings] = useState(false);
  const [invitations, setInvitations] = useState<IncomingInvitation[]>([]);
  const [sharing, setSharing] = useState<Contract | null | undefined>();

  async function refresh() {
    setError("");
    try {
      const [contractResponse, summaryResponse, settingsResponse, invitationsResponse] = await Promise.all([
        authClient.authenticatedFetch("/api/contracts"),
        authClient.authenticatedFetch("/api/summary"),
        authClient.authenticatedFetch("/api/settings"),
        authClient.authenticatedFetch("/api/invitations")
      ]);
      if (!contractResponse.ok || !summaryResponse.ok || !settingsResponse.ok || !invitationsResponse.ok) throw new Error("Daten konnten nicht geladen werden.");
      const contractPayload = await contractResponse.json() as { contracts: Contract[] };
      const summaryPayload = await summaryResponse.json() as { summary: Summary };
      const settingsPayload = await settingsResponse.json() as { settings: Settings };
      const invitationsPayload = await invitationsResponse.json() as { invitations: IncomingInvitation[] };
      setContracts(contractPayload.contracts);
      setSummary(summaryPayload.summary);
      setSettings(settingsPayload.settings);
      setInvitations(invitationsPayload.invitations);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Laden fehlgeschlagen.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("contract");
    if (id && contracts.length) setEditing(contracts.find((contract) => contract.id === id) ?? undefined);
  }, [contracts]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("de");
    return contracts.filter((contract) =>
      (status === "all" || contract.status === status)
      && (category === "all" || contract.category === category)
      && (!needle || `${contract.title} ${contract.provider} ${contract.contractNumber} ${contract.notes}`
        .toLocaleLowerCase("de").includes(needle))
    );
  }, [contracts, category, query, status]);

  async function signOut() {
    await authClient.signOut();
    window.location.assign(authClient.loginUrl());
  }

  function exportCsv() {
    const escape = (value: string | number | null) => `"${String(value ?? "").replaceAll("\"", "\"\"")}"`;
    const rows = [
      ["Titel", "Anbieter", "Kategorie", "Status", "Vertragsnummer", "Betrag", "Währung", "Abrechnung", "Beginn", "Ende", "Kündigungsfrist", "Hinweise"],
      ...contracts.map((contract) => [
        contract.title, contract.provider, contract.category, statusLabels[contract.status], contract.contractNumber,
        contract.amount, contract.currency, billingLabels[contract.billingCycle], contract.startDate,
        contract.endDate, contract.cancellationDeadline, contract.notes
      ])
    ];
    const blob = new Blob(["\uFEFF" + rows.map((row) => row.map(escape).join(";")).join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `vertraege-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function closeEditor() {
    setEditing(undefined);
    if (window.location.search) window.history.replaceState({}, "", window.location.pathname);
  }

  async function respondToInvitation(invitation: IncomingInvitation, accept: boolean) {
    setError("");
    const action = accept ? "accept" : "decline";
    const response = await authClient.authenticatedFetch(`/api/invitations/${invitation.id}/${action}`, { method: "POST" });
    if (!response.ok) {
      setError("Die Einladung konnte nicht verarbeitet werden.");
      return;
    }
    setInvitations((current) => current.filter((item) => item.id !== invitation.id));
    if (accept) await refresh();
    if (window.location.search) window.history.replaceState({}, "", window.location.pathname);
  }

  return (
    <AppShell
      appId="contracts"
      appName="Vertragsmanager"
      accountName={user.name}
      navigation={[{ label: "Übersicht", href: "#uebersicht" }, { label: "Verträge", href: "#vertraege" }]}
      accountAction={<button className="shell-account-action" onClick={() => void signOut()}>Abmelden</button>}
    >
      <main className="contracts-page">
        <section className="hero" id="uebersicht">
          <div>
            <p className="eyebrow">Deine Verträge. Deine Fristen.</p>
            <h1>Alles geregelt. <span>Rechtzeitig.</span></h1>
            <p>Behalte Kosten, Laufzeiten und Kündigungsfristen sicher an einem Ort im Blick.</p>
          </div>
          <div className="hero-actions">
            <button className="button ghost" onClick={() => settings && setShowSettings(true)}>Erinnerungen</button>
            <button className="button secondary" onClick={() => setSharing(null)}>Alle teilen</button>
            <button className="button primary large" onClick={() => setEditing(null)}><span aria-hidden="true">＋</span> Vertrag hinzufügen</button>
          </div>
          <div className="hero-orbit" aria-hidden="true"><div /><div /><div /></div>
        </section>

        {error && <div className="alert error" role="alert">{error}<button className="button small" onClick={() => void refresh()}>Erneut versuchen</button></div>}

        {invitations.length > 0 && (
          <section className="invitation-list" aria-label="Offene Einladungen">
            {invitations.map((invitation) => (
              <article className="invitation-card" key={invitation.id}>
                <div className="share-avatar" aria-hidden="true">{invitation.ownerName.slice(0, 1).toUpperCase()}</div>
                <div>
                  <strong>{invitation.ownerName} hat {invitation.contractTitle ? `„${invitation.contractTitle}“` : "alle Verträge"} mit dir geteilt.</strong>
                  <span>{invitation.role === "editor" ? "Bearbeiten und ansehen" : "Ansehen"} · Einladung für {user.email}</span>
                </div>
                <div className="invitation-actions">
                  <button className="button ghost small" onClick={() => void respondToInvitation(invitation, false)}>Ablehnen</button>
                  <button className="button primary small" onClick={() => void respondToInvitation(invitation, true)}>Annehmen</button>
                </div>
              </article>
            ))}
          </section>
        )}

        <section className="summary-grid" aria-label="Vertragsübersicht">
          <article className="summary-card"><span className="summary-icon green">V</span><div><span>Aktive Verträge</span><strong>{summary.active}</strong></div></article>
          <article className="summary-card"><span className="summary-icon orange">€</span><div><span>Monatliche Kosten</span><strong>{money(summary.monthly)}</strong><small>{money(summary.yearly)} pro Jahr</small></div></article>
          <article className="summary-card"><span className="summary-icon yellow">!</span><div><span>Fristen in 60 Tagen</span><strong>{summary.upcoming}</strong><small>{summary.nextDeadline ? `${formatDate(deadline(summary.nextDeadline))} · ${summary.nextDeadline.title}` : "Aktuell alles ruhig"}</small></div></article>
        </section>

        <section className="contracts-section" id="vertraege">
          <div className="section-title">
            <div><p className="eyebrow">Zentrale Übersicht</p><h2>Meine Verträge</h2></div>
            <button className="button secondary small" onClick={exportCsv} disabled={!contracts.length}>CSV exportieren</button>
          </div>

          <div className="filters">
            <label className="search-field"><span className="sr-only">Verträge durchsuchen</span><span aria-hidden="true">⌕</span><input type="search" placeholder="Anbieter, Vertrag oder Notiz suchen" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
            <label><span className="sr-only">Status filtern</span><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">Alle Status</option>{Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label><span className="sr-only">Kategorie filtern</span><select value={category} onChange={(event) => setCategory(event.target.value)}><option value="all">Alle Kategorien</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>
          </div>

          {loading ? (
            <div className="empty-state"><span className="spinner" /><h3>Deine Verträge werden geladen</h3></div>
          ) : filtered.length ? (
            <div className="contract-table">
              <div className="table-head"><span>Vertrag</span><span>Status</span><span>Kosten</span><span>Nächste Frist</span><span /></div>
              {filtered.map((contract) => {
                const due = deadline(contract);
                const days = daysUntil(due);
                return (
                  <button className="contract-row" key={contract.id} onClick={() => setEditing(contract)}>
                    <span className="contract-identity">
                      <span className={`contract-monogram ${contract.status}`}>{contract.title.slice(0, 1).toUpperCase()}</span>
                      <span>
                        <strong>{contract.title}{contract.accessRole !== "owner" && <span className="shared-label">Geteilt</span>}</strong>
                        <small>{contract.provider} · {contract.category}{contract.accessRole !== "owner" ? ` · ${contract.ownerName}` : ""}</small>
                      </span>
                    </span>
                    <span><span className={`status-badge ${contract.status}`}>{statusLabels[contract.status]}</span></span>
                    <span className="cost"><strong>{money(contract.amount, contract.currency)}</strong><small>{billingLabels[contract.billingCycle]}</small></span>
                    <span className={days !== null && days >= 0 && days <= 30 ? "deadline urgent" : "deadline"}><strong>{formatDate(due)}</strong><small>{days === null ? (contract.autoRenew ? "Verlängert sich" : "Unbefristet") : days < 0 ? "Frist abgelaufen" : days === 0 ? "Heute" : `In ${days} Tagen`}</small></span>
                    <span className="row-arrow" aria-hidden="true">›</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="empty-state">
              <div className="empty-illustration" aria-hidden="true"><span>1</span><span>2</span><span>3</span></div>
              <h3>{contracts.length ? "Keine passenden Verträge" : "Dein Vertragsordner ist bereit"}</h3>
              <p>{contracts.length ? "Passe Suche oder Filter an." : "Füge deinen ersten Vertrag hinzu und vergiss keine Kündigungsfrist mehr."}</p>
              {!contracts.length && <button className="button primary" onClick={() => setEditing(null)}>Ersten Vertrag hinzufügen</button>}
            </div>
          )}
        </section>
        <footer className="page-footer"><span>Privat gespeichert und nur mit berechtigten Personen geteilt.</span><span>{user.email}</span></footer>
      </main>

      {editing !== undefined && (
        <ContractForm
          contract={editing}
          onClose={closeEditor}
          onSaved={() => void refresh()}
          onDeleted={() => void refresh()}
          onShare={(contract) => {
            setEditing(undefined);
            setSharing(contract);
          }}
        />
      )}
      {sharing !== undefined && <SharingDialog contract={sharing} onClose={() => setSharing(undefined)} />}
      {showSettings && settings && <SettingsDialog initial={settings} onClose={() => setShowSettings(false)} />}
    </AppShell>
  );
}

export function App() {
  const { session, pending, error } = useSession();

  useEffect(() => {
    if (!pending && !session && !error) window.location.replace(authClient.loginUrl());
  }, [pending, session, error]);

  if (pending || (!session && !error)) return <main className="app-loading"><div className="spinner" /><p>IMANTAS-Konto wird geprüft …</p></main>;
  if (error) return (
    <main className="app-loading">
      <p>Das IMANTAS-Konto konnte nicht geprüft werden.</p>
      <button className="button secondary" onClick={() => window.location.reload()}>Erneut versuchen</button>
    </main>
  );
  if (!session) return <main className="app-loading">Weiterleitung zur Anmeldung …</main>;
  return <ContractManager user={session.user} />;
}

