import { useState } from "react";
import { useStore } from "../lib/store";
import { useShallow } from "zustand/react/shallow";
import { LT_SERVERS } from "../lib/api";
import { Check, X } from "lucide-react";

export function SyncView() {
  const {
    ltConnected, ltStatus, role, roomCode, users, pendingJoins, chat,
  } = useStore(
    useShallow((s) => ({
      ltConnected: s.ltConnected,
      ltStatus: s.ltStatus,
      role: s.role,
      roomCode: s.roomCode,
      users: s.users,
      pendingJoins: s.pendingJoins,
      chat: s.chat,
    }))
  );
  const ltConnect = useStore((s) => s.ltConnect);
  const ltLeave = useStore((s) => s.ltLeave);
  const ltApprove = useStore((s) => s.ltApprove);
  const ltReject = useStore((s) => s.ltReject);
  const ltChat = useStore((s) => s.ltChat);

  const [username, setUsername] = useState("desktop");
  const [server, setServer] = useState(LT_SERVERS[0].url);
  const [code, setCode] = useState("");
  const [chatInput, setChatInput] = useState("");

  const inRoom = role !== "none" && (roomCode || ltConnected);

  return (
    <div className="main">
      <h1>Escuchar juntos</h1>

      <div className="card" style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span className={`status-dot ${ltConnected ? "on" : "off"}`} />
        <span style={{ fontSize: 14 }}>
          {ltConnected ? "Conectado" : "Desconectado"}{ltStatus ? ` · ${ltStatus}` : ""}
          {role !== "none" ? ` · ${role === "host" ? "anfitrión" : "invitado"}` : ""}
        </span>
      </div>

      {!inRoom ? (
        <>
          <div className="card">
            <h2 style={{ marginTop: 0 }}>Configuración</h2>
            <div className="field">
              <label>Tu nombre</label>
              <input value={username} onChange={(e) => setUsername(e.target.value)} />
            </div>
            <div className="field">
              <label>Servidor</label>
              <select value={server} onChange={(e) => setServer(e.target.value)}>
                {LT_SERVERS.map((s) => (
                  <option key={s.url} value={s.url}>{s.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="row-gap">
            <div className="card" style={{ flex: 1, minWidth: 240 }}>
              <h2 style={{ marginTop: 0 }}>Crear sala</h2>
              <p className="empty" style={{ paddingTop: 0 }}>Vos sos el anfitrión. El celular se une con el código.</p>
              <button className="btn" onClick={() => ltConnect(server, username, "create")}>Crear sala</button>
            </div>
            <div className="card" style={{ flex: 1, minWidth: 240 }}>
              <h2 style={{ marginTop: 0 }}>Unirse a sala</h2>
              <div className="field">
                <label>Código de sala</label>
                <input value={code} maxLength={6}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="ABC123" />
              </div>
              <button className="btn ghost" onClick={() => ltConnect(server, username, "join", code)}>Unirse</button>
            </div>
          </div>
        </>
      ) : (
        <>
          {roomCode && (
            <div className="card" style={{ textAlign: "center" }}>
              <div className="empty" style={{ padding: 0 }}>Código de sala</div>
              <div className="room-code">{roomCode}</div>
              <div className="empty" style={{ padding: "8px 0 0" }}>
                Ingresá este código en ViVi Music en el celular para sincronizar.
              </div>
            </div>
          )}

          <div className="card">
            <h2 style={{ marginTop: 0 }}>En la sala</h2>
            {users.length === 0 ? (
              <p className="empty" style={{ padding: 0 }}>Esperando a que se unan…</p>
            ) : (
              users.map((u) => (
                <span key={u.user_id} className="user-chip">
                  {u.username}{u.is_host ? " 👑" : ""}
                </span>
              ))
            )}

            {pendingJoins.map((p) => (
              <div className="pending" key={p.userId}>
                <span>{p.username} quiere unirse</span>
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="icon-btn fav-on" onClick={() => ltApprove(p.userId)}><Check size={18} /></button>
                  <button className="icon-btn" onClick={() => ltReject(p.userId)}><X size={18} /></button>
                </div>
              </div>
            ))}
          </div>

          <div className="card">
            <h2 style={{ marginTop: 0 }}>Chat</h2>
            <div className="chat-box">
              {chat.length === 0 && <p className="empty" style={{ padding: 0 }}>Sin mensajes.</p>}
              {chat.map((m, i) => (
                <div className="chat-msg" key={i}><b>{m.username}:</b> {m.message}</div>
              ))}
            </div>
            <div className="search-bar" style={{ margin: 0 }}>
              <input value={chatInput} onChange={(e) => setChatInput(e.target.value)}
                placeholder="Mensaje…"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && chatInput.trim()) {
                    ltChat(chatInput.trim());
                    setChatInput("");
                  }
                }} />
            </div>
          </div>

          <button className="btn danger" onClick={ltLeave}>Salir de la sala</button>
        </>
      )}
    </div>
  );
}
