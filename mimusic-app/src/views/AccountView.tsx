import { useEffect, useState } from "react";
import { useStore } from "../lib/store";
import { api } from "../lib/api";
import {
  LogIn,
  LogOut,
  ExternalLink,
  KeyRound,
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
} from "lucide-react";
import type { YtmusicOAuthConfig } from "../lib/types";

export function AccountView() {
  const ytmusic = useStore((s) => s.ytmusic);
  const ytmusicLoginPending = useStore((s) => s.ytmusicLoginPending);
  const ytmusicLoginError = useStore((s) => s.ytmusicLoginError);
  const refreshYtmusic = useStore((s) => s.refreshYtmusic);
  const startYtmusicLogin = useStore((s) => s.startYtmusicLogin);
  const logoutYtmusic = useStore((s) => s.logoutYtmusic);
  const clearYtmusicError = useStore((s) => s.clearYtmusicError);

  const [cfg, setCfg] = useState<YtmusicOAuthConfig | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [savingCfg, setSavingCfg] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [showConfigForm, setShowConfigForm] = useState(false);

  useEffect(() => {
    refreshYtmusic();
    api.ytmusicGetOAuthConfig().then((c) => {
      setCfg(c);
      if (c.client_id) setClientId(c.client_id);
    });
  }, [refreshYtmusic]);

  const saveConfig = async () => {
    if (!clientId.trim() || !clientSecret.trim()) return;
    setSavingCfg(true);
    try {
      await api.ytmusicSetOAuthConfig(clientId.trim(), clientSecret.trim());
      const c = await api.ytmusicGetOAuthConfig();
      setCfg(c);
      setShowConfigForm(false);
      setClientSecret("");
      await refreshYtmusic();
    } finally {
      setSavingCfg(false);
    }
  };

  const clearConfig = async () => {
    await api.ytmusicClearOAuthConfig();
    const c = await api.ytmusicGetOAuthConfig();
    setCfg(c);
    setClientId("");
    setClientSecret("");
    setShowConfigForm(false);
    await refreshYtmusic();
  };

  const beginLogin = async () => {
    const res = await startYtmusicLogin();
    if (res) {
      // Backend has already opened the browser; this is a backup in case the
      // user's default browser didn't pick it up automatically.
      window.open(res.auth_url, "_blank", "noopener,noreferrer");
    }
  };

  const needsConfig = !ytmusic?.configured;
  const canLogin = ytmusic?.configured && !ytmusic?.signed_in;

  return (
    <div className="account-view">
      <h1>Cuenta</h1>

      <section className="card account-card">
        <header className="account-card-head">
          <div className="account-card-title">
            <span className="ytm-badge">YT</span>
            <div>
              <h2>YouTube Music</h2>
              <p className="muted">
                Inicia sesión con tu cuenta de Google para sincronizar tus playlists
                de YouTube Music en MIMUSIC. Un solo clic después de configurar las
                credenciales la primera vez.
              </p>
            </div>
          </div>
          <div className="account-status">
            {ytmusic?.signed_in ? (
              <span className="status-chip on">
                <CheckCircle2 size={14} /> Conectado
              </span>
            ) : ytmusicLoginPending ? (
              <span className="status-chip pending">
                <Loader2 size={14} className="spin" /> Conectando…
              </span>
            ) : ytmusic?.configured ? (
              <span className="status-chip off">
                <XCircle size={14} /> Sin conectar
              </span>
            ) : (
              <span className="status-chip off">
                <XCircle size={14} /> Sin configurar
              </span>
            )}
          </div>
        </header>

        {ytmusic?.signed_in && ytmusic.account && (
          <div className="account-info">
            <div className="account-avatar" aria-hidden>
              {(ytmusic.account.name || ytmusic.account.email || "?").charAt(0).toUpperCase()}
            </div>
            <div>
              <div className="account-name">{ytmusic.account.name || "(sin nombre)"}</div>
              <div className="account-email">{ytmusic.account.email}</div>
            </div>
            <button className="btn ghost danger" onClick={() => logoutYtmusic()}>
              <LogOut size={14} /> Cerrar sesión
            </button>
          </div>
        )}

        {ytmusicLoginError && (
          <div className="account-error">
            <strong>Error:</strong> {ytmusicLoginError}
            <button className="link-btn" onClick={clearYtmusicError}>
              Descartar
            </button>
          </div>
        )}

        {/* One-time OAuth config */}
        {(needsConfig || showConfigForm) && (
          <div className="oauth-config">
            <h3>
              <KeyRound size={16} /> Configuración inicial (una sola vez)
            </h3>
            <p className="muted small">
              Necesitás crear tus propias credenciales OAuth en Google Cloud Console.
              Tarda 2 minutos y se hace una vez. MIMUSIC no puede incluir credenciales
              propias porque Google las revocaría si la app se distribuye. Instrucciones:
            </p>
            <ol className="cookie-steps">
              <li>
                Andá a{" "}
                <a
                  href="https://console.cloud.google.com/apis/credentials"
                  target="_blank"
                  rel="noreferrer"
                >
                  Google Cloud Console <ExternalLink size={11} />
                </a>{" "}
                y creá un proyecto (o usá uno existente).
              </li>
              <li>
                En <strong>APIs &amp; Services → Library</strong>, habilitá{" "}
                <strong>YouTube Data API v3</strong>.
              </li>
              <li>
                En <strong>APIs &amp; Services → OAuth consent screen</strong>, elegí
                tipo <strong>External</strong>, poné un nombre, guardá. Agregá tu
                email como <em>test user</em> (mientras la app esté en modo Testing
                no necesita verificación de Google).
              </li>
              <li>
                En <strong>APIs &amp; Services → Credentials → Create credentials →
                OAuth client ID</strong>, tipo <strong>Desktop app</strong>. Pegá el
                Client ID y Client Secret abajo.
              </li>
            </ol>

            <div className="field">
              <label>Client ID</label>
              <input
                type="text"
                value={clientId}
                placeholder="xxxxx.apps.googleusercontent.com"
                onChange={(e) => setClientId(e.target.value)}
                spellCheck={false}
                autoComplete="off"
              />
            </div>
            <div className="field">
              <label>Client Secret</label>
              <div className="secret-row">
                <input
                  type={showSecret ? "text" : "password"}
                  value={clientSecret}
                  placeholder="GOCSPX-…"
                  onChange={(e) => setClientSecret(e.target.value)}
                  spellCheck={false}
                  autoComplete="off"
                />
                <button
                  className="link-btn"
                  type="button"
                  onClick={() => setShowSecret((v) => !v)}
                >
                  {showSecret ? "Ocultar" : "Mostrar"}
                </button>
              </div>
            </div>
            <div className="row-gap">
              <button
                className="btn"
                onClick={saveConfig}
                disabled={!clientId.trim() || !clientSecret.trim() || savingCfg}
              >
                {savingCfg ? (
                  <>
                    <Loader2 size={14} className="spin" /> Guardando…
                  </>
                ) : (
                  <>Guardar credenciales</>
                )}
              </button>
              {cfg?.client_id && (
                <button className="btn ghost danger" onClick={clearConfig}>
                  Borrar
                </button>
              )}
            </div>
          </div>
        )}

        {/* 1-click login */}
        {canLogin && !showConfigForm && (
          <div className="oauth-login">
            <button
              className="btn primary"
              onClick={beginLogin}
              disabled={ytmusicLoginPending}
            >
              {ytmusicLoginPending ? (
                <>
                  <Loader2 size={16} className="spin" /> Abriendo navegador…
                </>
              ) : (
                <>
                  <LogIn size={16} /> Acceder con Google
                </>
              )}
            </button>
            <p className="muted small">
              Se abre tu navegador, autorizás una vez y volvés a MIMUSIC. La sesión
              queda guardada — no tenés que volver a hacerlo.
            </p>
            <button
              className="btn ghost"
              onClick={() => setShowConfigForm(true)}
              disabled={ytmusicLoginPending}
            >
              <KeyRound size={14} /> Editar credenciales
            </button>
          </div>
        )}

        <div className="muted small footnote">
          <RefreshCw size={11} /> Alcance: <code>youtube.readonly</code> (solo lectura).
          Las credenciales se guardan localmente en tu equipo. Los tokens se refrescan
          automáticamente cuando expiran.
        </div>
      </section>
    </div>
  );
}
