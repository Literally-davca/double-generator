import { useState } from "react";
import type { Language } from "../types/dobble";
import type { McpAccessMode, McpActivityItem, McpServerInfo } from "../hooks/useMcpBridge";
import { ICONS, MdiIcon } from "./icons";

export interface McpModalProps {
  lang: Language;
  open: boolean;
  onClose: () => void;
  projectTitle: string;
  serverInfo: McpServerInfo | null;
  isExposed: boolean;
  isConnecting: boolean;
  error: string | null;
  wsConnected: boolean;
  transportKind: "ws" | "sse" | null;
  projectId: string | null;
  pin: string | null;
  accessMode: McpAccessMode;
  connectedAgents: number;
  activityLog: McpActivityItem[];
  onExpose: () => void;
  onUnpublish: () => void;
  onSetAccessMode: (mode: McpAccessMode) => void;
  onRegeneratePin: () => void;
  onToast: (msg: string) => void;
}

export function McpModal({
  lang,
  open,
  onClose,
  projectTitle,
  serverInfo,
  isExposed,
  isConnecting,
  error,
  wsConnected,
  transportKind,
  projectId,
  pin,
  accessMode,
  connectedAgents,
  activityLog,
  onExpose,
  onUnpublish,
  onSetAccessMode,
  onRegeneratePin,
  onToast,
}: McpModalProps) {
  const cs = lang === "cs";
  const [showConfig, setShowConfig] = useState(false);

  if (!open) return null;

  const mcpUrl = serverInfo?.endpoints.streamableHttp || `${window.location.origin}/mcp`;
  const sseUrl = serverInfo?.endpoints.sse || `${window.location.origin}/sse`;
  const ttlMin = serverInfo?.ttlMinutes ?? 15;

  const starterPrompt = pin
    ? cs
      ? `Připoj se k mému Dobble projektu „${projectTitle}“ v Double Generator MCP pomocí PINu ${pin} (zavolej nástroj connect_project). Podívej se na aktuální stav a náhled karty (render_card_preview) a pak mi pomoz projekt upravit podle mých pokynů.`
      : `Connect to my Dobble project "${projectTitle}" in Double Generator MCP using PIN ${pin} (call connect_project). Inspect the current state and render a card preview (render_card_preview), then help me edit the project.`
    : "";

  const mcpClientConfig = JSON.stringify(
    {
      mcpServers: {
        "double-generator": {
          url: mcpUrl,
        },
      },
    },
    null,
    2,
  );

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onToast(cs ? `${label} zkopírováno do schránky` : `${label} copied to clipboard`);
    } catch {
      onToast(cs ? "Nepodařilo se zkopírovat" : "Copy failed");
    }
  };

  return (
    <div
      className="ep-no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="MCP Bridge"
        className="w-full max-w-[600px] overflow-hidden rounded-3xl border border-line bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line-subtle px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                isExposed
                  ? "bg-success-tint text-success"
                  : "bg-accent-surface text-primary"
              }`}
            >
              <MdiIcon path={isExposed ? ICONS.mcpOnline : ICONS.mcpOffline} size={20} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-fg">
                {cs ? "Vystavit projekt na MCP" : "Expose Project to MCP"}
              </h2>
              <p className="text-xs text-fg-muted">
                {isExposed
                  ? cs
                    ? `Online (${wsConnected ? (transportKind === "sse" ? "živé HTTP SSE" : "živý WebSocket") : "připojuji…"}) · ${connectedAgents} připojených AI · RAM TTL ${ttlMin} min`
                    : `Online (${wsConnected ? (transportKind === "sse" ? "live HTTP SSE" : "live WebSocket") : "reconnecting…"}) · ${connectedAgents} AI connected · RAM TTL ${ttlMin}m`
                  : cs
                    ? "Umožní AI agentovi vidět a upravovat tento projekt živě v prohlížeči."
                    : "Allow an AI agent to inspect and edit this project live in your browser."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-fg-muted hover:bg-surface-muted hover:text-fg"
          >
            <MdiIcon path={ICONS.close} size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[75vh] space-y-4 overflow-y-auto px-6 py-4">
          {error && (
            <div className="flex items-start gap-2 rounded-2xl border border-danger-line bg-danger-tint px-4 py-2.5 text-xs font-medium text-danger">
              <MdiIcon path={ICONS.alert} size={17} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!isExposed ? (
            <div className="space-y-4 rounded-2xl border border-line bg-surface-subtle p-5 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-surface text-primary">
                <MdiIcon path={ICONS.key} size={24} />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-fg">
                  {cs
                    ? "Bezpečné propojení přes jednorázový PIN"
                    : "Secure connection via per-project PIN"}
                </h3>
                <p className="mx-auto max-w-md text-xs leading-relaxed text-fg-muted">
                  {cs
                    ? `Projekt zůstane uložený u tebe v prohlížeči. Server v Dockeru podrží dočasný snapshot pouze v RAM (po zavření záložky se po ${ttlMin} minutách automaticky smaže) a bez PINu AI žádný cizí projekt neuvidí.`
                    : `Your project stays in browser IndexedDB. The Docker server keeps a temporary RAM-only snapshot (auto-deleted ${ttlMin}m after tab close) and AI cannot see any project without its PIN.`}
                </p>
              </div>
              <button
                type="button"
                disabled={isConnecting}
                onClick={onExpose}
                className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-2.5 text-sm font-semibold text-on-fill shadow-sm transition-colors hover:bg-primary-hover disabled:opacity-60"
              >
                <MdiIcon path={ICONS.mcpOnline} size={18} />
                <span>
                  {isConnecting
                    ? cs
                      ? "Připojuji k MCP serveru…"
                      : "Connecting to MCP server…"
                    : cs
                      ? "Vystavit tento projekt na MCP"
                      : "Expose this project to MCP"}
                </span>
              </button>
            </div>
          ) : (
            <>
              {/* 1. PIN Box */}
              <div className="rounded-2xl border border-accent-selected bg-accent-tint p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
                      {cs ? "PIN tohoto projektu" : "Project PIN"}
                    </div>
                    <div className="mt-1 font-mono text-2xl font-extrabold tracking-[0.18em] text-fg">
                      {pin || "…"}
                    </div>
                    {projectId && (
                      <div className="mt-0.5 font-mono text-[10.5px] text-fg-muted">
                        ID: {projectId}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!pin}
                      onClick={() => pin && void copyText(pin, "PIN")}
                      className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-on-fill shadow-xs hover:bg-primary-hover disabled:opacity-50"
                    >
                      <MdiIcon path={ICONS.copy} size={14} />
                      <span>{cs ? "Kopírovat PIN" : "Copy PIN"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onRegeneratePin}
                      title={cs ? "Zneplatní starý PIN a vygeneruje nový" : "Revoke old PIN and issue a new one"}
                      className="inline-flex items-center gap-1 rounded-full border border-accent-selected bg-surface px-3 py-1.5 text-xs font-semibold text-fg-body hover:bg-accent-surface hover:text-primary"
                    >
                      <MdiIcon path={ICONS.refresh} size={14} />
                      <span>{cs ? "Obnovit PIN" : "New PIN"}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* 2. Starter Prompt with integrated PIN */}
              <div className="space-y-2 rounded-2xl border border-line bg-surface-subtle p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-fg">
                    {cs ? "Prvotní prompt pro AI (s integrovaným PINem)" : "Starter prompt for AI (with PIN)"}
                  </span>
                  <button
                    type="button"
                    disabled={!starterPrompt}
                    onClick={() => void copyText(starterPrompt, cs ? "Prompt" : "Prompt")}
                    className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold text-primary hover:border-primary hover:bg-accent-tint"
                  >
                    <MdiIcon path={ICONS.copy} size={13} />
                    <span>{cs ? "Kopírovat prompt" : "Copy prompt"}</span>
                  </button>
                </div>
                <p className="select-all rounded-xl border border-line-subtle bg-surface p-2.5 text-xs leading-relaxed text-fg-body">
                  {starterPrompt}
                </p>
              </div>

              {/* 3. Permissions Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line px-4 py-3">
                <div className="flex items-center gap-2">
                  <MdiIcon path={ICONS.lock} size={17} className="text-fg-secondary" />
                  <div>
                    <div className="text-xs font-semibold text-fg">
                      {cs ? "Oprávnění AI agenta" : "AI agent permissions"}
                    </div>
                    <div className="text-[11px] text-fg-muted">
                      {accessMode === "read-write"
                        ? cs
                          ? "Může číst i upravovat karty (vše lze vrátit přes Ctrl+Z)."
                          : "Can read and edit cards (all edits support Ctrl+Z)."
                        : cs
                          ? "Pouze čtení a náhledy — žádné úpravy nejsou povoleny."
                          : "Read-only inspection and previews — edits blocked."}
                    </div>
                  </div>
                </div>
                <div className="inline-flex rounded-xl bg-surface-muted p-0.5">
                  <button
                    type="button"
                    onClick={() => onSetAccessMode("read-write")}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                      accessMode === "read-write"
                        ? "bg-surface text-primary shadow-2xs"
                        : "text-fg-secondary"
                    }`}
                  >
                    {cs ? "Čtení i úpravy" : "Read & Write"}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetAccessMode("read-only")}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                      accessMode === "read-only"
                        ? "bg-surface text-primary shadow-2xs"
                        : "text-fg-secondary"
                    }`}
                  >
                    {cs ? "Pouze čtení" : "Read-Only"}
                  </button>
                </div>
              </div>

              {/* 4. Collapsible MCP Client Setup */}
              <div className="rounded-2xl border border-line">
                <button
                  type="button"
                  onClick={() => setShowConfig((s) => !s)}
                  className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-semibold text-fg hover:bg-surface-subtle"
                >
                  <span>
                    {cs
                      ? "Nastavení MCP serveru v AI klientovi (stačí přidat 1×)"
                      : "MCP client setup (one-time config)"}
                  </span>
                  <MdiIcon path={showConfig ? ICONS.chevronUp : ICONS.chevronDown} size={16} />
                </button>
                {showConfig && (
                  <div className="space-y-2 border-t border-line-subtle px-4 py-3 text-xs">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-fg-muted">
                      <span className="truncate">
                        Streamable HTTP: <code className="font-mono text-fg">{mcpUrl}</code>
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyText(mcpUrl, "MCP URL")}
                        className="shrink-0 font-semibold text-primary hover:underline"
                      >
                        {cs ? "Kopírovat URL" : "Copy URL"}
                      </button>
                    </div>
                    <div className="text-[11px] text-fg-muted">
                      Legacy SSE: <code className="font-mono text-fg">{sseUrl}</code>
                    </div>
                    <div className="relative">
                      <pre className="overflow-x-auto rounded-xl border border-line-subtle bg-canvas p-3 font-mono text-[11px] text-fg">
                        {mcpClientConfig}
                      </pre>
                      <button
                        type="button"
                        onClick={() => void copyText(mcpClientConfig, "JSON config")}
                        className="absolute right-2 top-2 rounded-lg border border-line bg-surface px-2 py-0.5 text-[10.5px] font-semibold text-primary hover:bg-accent-tint"
                      >
                        {cs ? "Kopírovat" : "Copy"}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 5. Live AI Activity Log */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-fg-muted">
                  {cs ? "Poslední akce AI" : "Recent AI activity"}
                </div>
                {activityLog.length === 0 ? (
                  <div className="rounded-xl border border-line-subtle bg-surface-subtle px-3 py-2.5 text-xs text-fg-muted">
                    {cs
                      ? "Zatím žádná aktivita. Vlož prompt s PINem do AI klienta."
                      : "No AI activity yet. Paste the prompt with PIN into your AI client."}
                  </div>
                ) : (
                  <div className="max-h-36 space-y-1 overflow-y-auto rounded-xl border border-line-subtle bg-surface-subtle p-2">
                    {activityLog.slice(0, 10).map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-surface px-2.5 py-1.5 text-[11.5px]"
                      >
                        <div className="min-w-0 flex-1 truncate">
                          <span className="font-semibold text-fg">{entry.summary}</span>
                          <span className="ml-1.5 font-mono text-[10px] text-fg-subtle">
                            {entry.tool}
                          </span>
                        </div>
                        <span className="shrink-0 text-[10.5px] text-fg-muted tabular-nums">
                          {new Date(entry.timestamp).toLocaleTimeString(cs ? "cs-CZ" : "en-GB", {
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit",
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-line-subtle bg-surface-subtle px-6 py-3.5">
          {isExposed ? (
            <button
              type="button"
              onClick={onUnpublish}
              className="inline-flex items-center gap-1.5 rounded-full border border-danger-line bg-danger-tint px-4 py-1.5 text-xs font-semibold text-danger hover:bg-danger hover:text-white"
            >
              <MdiIcon path={ICONS.mcpOffline} size={15} />
              <span>{cs ? "Ukončit vystavení" : "Stop exposing"}</span>
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-line bg-surface px-4 py-1.5 text-xs font-semibold text-fg-body hover:bg-surface-muted"
          >
            {cs ? "Zavřít" : "Close"}
          </button>
        </div>
      </div>
    </div>
  );
}
