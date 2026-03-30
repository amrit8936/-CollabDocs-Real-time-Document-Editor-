import { useEffect, useRef, useState, useCallback } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import api from "../api";
import { createSocket } from "../socket";

/* ------------------------------------------------------------------ */
/*  Helpers                                                             */
/* ------------------------------------------------------------------ */
const getId = (field) => {
  if (!field) return "";
  if (typeof field === "object" && field._id) return field._id.toString();
  return field.toString();
};

const Avatar = ({ name, color = "indigo" }) => {
  const palettes = {
    indigo: "from-indigo-500 to-violet-600",
    blue: "from-blue-500 to-cyan-600",
    emerald: "from-emerald-500 to-teal-600",
    rose: "from-rose-500 to-pink-600",
    amber: "from-amber-500 to-orange-600",
  };
  const keys = Object.keys(palettes);
  const letter = (name || "?")[0].toUpperCase();
  const auto = keys[letter.charCodeAt(0) % keys.length];
  const grad = palettes[color] || palettes[auto];
  return (
    <span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${grad} text-xs font-bold text-white`}>
      {letter}
    </span>
  );
};

const SAVE_INTERVAL_MS = 5000;

/* ------------------------------------------------------------------ */
/*  Status helpers                                                      */
/* ------------------------------------------------------------------ */
const STATUS = {
  LOADING: { label: "Loading…", cls: "text-slate-400" },
  CONNECTED: { label: "Connected", cls: "text-emerald-400" },
  EDITING: { label: "Unsaved changes", cls: "text-amber-400" },
  SAVING: { label: "Saving…", cls: "text-indigo-400" },
  SAVED: { label: "Saved ✓", cls: "text-emerald-400" },
  DISCONNECTED: { label: "Disconnected", cls: "text-rose-400" },
  ERROR: { label: "Error", cls: "text-rose-400" },
};

/* ================================================================== */
/*  Editor                                                              */
/* ================================================================== */
const Editor = () => {
  const { id } = useParams();
  const navigate = useNavigate();

  /* ---- state ---- */
  const [doc, setDoc] = useState(null);
  const [content, setContent] = useState("");
  const [statusKey, setStatusKey] = useState("LOADING");
  const [loadError, setLoadError] = useState("");
  const [activeUsers, setActiveUsers] = useState([]);   // { userId, name, socketId }
  const [cursors, setCursors] = useState([]);            // { userId, name, cursor }
  const [shareEmail, setShareEmail] = useState("");
  const [shareRole, setShareRole] = useState("viewer");
  const [shareMsg, setShareMsg] = useState({ type: "", text: "" });
  const [versionLoading, setVersionLoading] = useState(false);
  const [sideTab, setSideTab] = useState("share");       // "share" | "history"
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");

  /* ---- refs ---- */
  const socketRef   = useRef(null);
  const saveTimer   = useRef(null);
  const contentRef  = useRef("");
  const lastSaved   = useRef("");
  const textareaRef = useRef(null);

  const user = JSON.parse(localStorage.getItem("user") || "{}");

  /* ---------------------------------------------------------------- */
  /*  Fetch document via REST                                          */
  /* ---------------------------------------------------------------- */
  const fetchDoc = useCallback(async () => {
    setLoadError("");
    setStatusKey("LOADING");
    try {
      const { data } = await api.get(`/api/docs/${id}`);
      setDoc(data);
      const c = data.content || "";
      setContent(c);
      contentRef.current = c;
      lastSaved.current  = c;
      setStatusKey("CONNECTED");
    } catch (err) {
      const msg = err.response?.data?.message || err.message || "Failed to load document";
      setLoadError(msg);
      setStatusKey("ERROR");
    }
  }, [id]);

  useEffect(() => { fetchDoc(); }, [fetchDoc]);

  /* ---------------------------------------------------------------- */
  /*  Socket lifecycle                                                 */
  /* ---------------------------------------------------------------- */
  useEffect(() => {
    const socket = createSocket();
    socketRef.current = socket;

    socket.on("connect", () => {
      socket.emit("join-doc", { docId: id });
    });

    /* Server sends latest content + active user list on join */
    socket.on("doc-sync", ({ content: c, activeUsers: au }) => {
      const text = c || "";
      setContent(text);
      contentRef.current = text;
      lastSaved.current  = text;
      if (au) setActiveUsers(au);
      setStatusKey("CONNECTED");
    });

    /* Another user edited */
    socket.on("doc-update", ({ content: c, userId }) => {
      if (userId === user.id) return;
      const text = c || "";
      setContent(text);
      contentRef.current = text;
      lastSaved.current  = text;
    });

    /* Server confirmed auto-save */
    socket.on("doc-saved", () => {
      lastSaved.current = contentRef.current;
      setStatusKey("SAVED");
    });

    /* Cursor positions from other users */
    socket.on("cursor-update", ({ cursor, userId, name, socketId }) => {
      if (userId === user.id) return;
      setCursors((prev) => {
        const filtered = prev.filter((c) => c.userId !== userId);
        return [...filtered, { userId, name, cursor, socketId }];
      });
    });

    /* New user joined the document room */
    socket.on("user-joined", ({ userId, name, socketId }) => {
      setActiveUsers((prev) => {
        const exists = prev.some((u) => u.userId === userId);
        if (exists) return prev;
        return [...prev, { userId, name, socketId }];
      });
    });

    /* User left the document room */
    socket.on("user-left", ({ userId, socketId }) => {
      setActiveUsers((prev) => prev.filter((u) => u.socketId !== socketId));
      setCursors((prev) => prev.filter((c) => c.userId !== userId));
    });

    socket.on("error-message", (msg) => {
      setLoadError(msg);
      setStatusKey("ERROR");
    });

    socket.on("disconnect", () => setStatusKey("DISCONNECTED"));
    socket.on("connect_error", () => setStatusKey("DISCONNECTED"));

    return () => socket.disconnect();
  }, [id, user.id]);

  /* ---------------------------------------------------------------- */
  /*  Auto-save every 5 s via Socket (no stale closure!)              */
  /* ---------------------------------------------------------------- */
  useEffect(() => {
    if (!doc) return;

    saveTimer.current = setInterval(() => {
      const curr = contentRef.current;
      if (curr === lastSaved.current) return;
      if (!socketRef.current?.connected) {
        // Fallback: REST API save
        api.put(`/api/docs/${id}`, { content: curr })
          .then(() => { lastSaved.current = curr; setStatusKey("SAVED"); })
          .catch(() => setStatusKey("ERROR"));
        return;
      }
      setStatusKey("SAVING");
      socketRef.current.emit("save-doc", { docId: id, content: curr });
    }, SAVE_INTERVAL_MS);

    return () => clearInterval(saveTimer.current);
  }, [doc, id]);

  /* ---------------------------------------------------------------- */
  /*  Handlers                                                         */
  /* ---------------------------------------------------------------- */
  const onChange = (e) => {
    const next = e.target.value;
    setContent(next);
    contentRef.current = next;
    setStatusKey("EDITING");
    socketRef.current?.emit("doc-change", { docId: id, content: next });
  };

  const onCursorMove = (e) => {
    socketRef.current?.emit("cursor-change", {
      docId: id,
      cursor: e.target.selectionStart,
    });
  };

  /* ---- Save version ---- */
  const saveVersion = async () => {
    setVersionLoading(true);
    try {
      // Flush current content first
      await api.put(`/api/docs/${id}`, { content: contentRef.current });
      lastSaved.current = contentRef.current;
      const { data } = await api.post(`/api/docs/${id}/versions`);
      setDoc((prev) => ({ ...prev, versions: data }));
      setStatusKey("SAVED");
    } catch {
      setStatusKey("ERROR");
    } finally {
      setVersionLoading(false);
    }
  };

  /* ---- Restore version ---- */
  const restoreVersion = async (versionId) => {
    if (!window.confirm("Restore this version? Current content will be overwritten.")) return;
    try {
      const { data } = await api.post(`/api/docs/${id}/restore/${versionId}`);
      setDoc(data);
      const c = data.content || "";
      setContent(c);
      contentRef.current = c;
      lastSaved.current  = c;
      setStatusKey("SAVED");
      socketRef.current?.emit("doc-change", { docId: id, content: c });
    } catch (err) {
      alert(err.response?.data?.message || "Restore failed");
    }
  };

  /* ---- Share document ---- */
  const shareDoc = async (e) => {
    e.preventDefault();
    if (!shareEmail.trim()) return;
    setShareMsg({ type: "", text: "" });
    try {
      const { data } = await api.post(`/api/docs/${id}/share`, {
        email: shareEmail.trim(),
        role: shareRole,
      });
      setDoc(data);
      setShareEmail("");
      setShareMsg({ type: "ok", text: `Shared with ${shareEmail} as ${shareRole}` });
      setTimeout(() => setShareMsg({ type: "", text: "" }), 3000);
    } catch (err) {
      setShareMsg({ type: "err", text: err.response?.data?.message || "Failed to share" });
    }
  };

  /* ---- Remove collaborator ---- */
  const removeCollaborator = async (userId) => {
    if (!window.confirm("Remove this collaborator?")) return;
    try {
      const { data } = await api.delete(`/api/docs/${id}/collaborators/${userId}`);
      setDoc(data);
    } catch (err) {
      alert(err.response?.data?.message || "Remove failed");
    }
  };

  /* ---- Inline title edit ---- */
  const startTitleEdit = () => {
    setTitleDraft(doc.title);
    setTitleEditing(true);
  };
  const saveTitle = async () => {
    setTitleEditing(false);
    if (!titleDraft.trim() || titleDraft === doc.title) return;
    try {
      const { data } = await api.put(`/api/docs/${id}`, { title: titleDraft });
      setDoc((prev) => ({ ...prev, title: data.title }));
    } catch { /* ignore */ }
  };

  /* ---------------------------------------------------------------- */
  /*  Derived                                                          */
  /* ---------------------------------------------------------------- */
  const isOwner = getId(doc?.owner) === user.id;
  const status  = STATUS[statusKey] || STATUS.LOADING;
  const wordCount = content.trim() ? content.trim().split(/\s+/).length : 0;

  /* ---- Cursor colors ---- */
  const cursorColors = ["#6366f1", "#06b6d4", "#10b981", "#f59e0b", "#ec4899"];

  /* ================================================================ */
  /*  Render: loading / error                                          */
  /* ================================================================ */
  if (loadError && !doc) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="glass-strong doc-shadow rounded-2xl p-10 text-center max-w-sm w-full">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15">
            <svg className="h-7 w-7 text-rose-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <p className="text-lg font-semibold text-white">Can't open document</p>
          <p className="mt-1 text-sm text-slate-400">{loadError}</p>
          <div className="mt-6 flex flex-col gap-2">
            <button className="btn-primary w-full" onClick={fetchDoc}>
              Try again
            </button>
            <button className="btn-ghost w-full" onClick={() => navigate("/docs")}>
              Back to dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!doc) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="flex items-center gap-3">
          <span className="spinner !w-7 !h-7" />
          <span className="text-slate-400">Loading document…</span>
        </div>
      </div>
    );
  }

  /* ================================================================ */
  /*  Main render                                                      */
  /* ================================================================ */
  return (
    <div className="flex flex-col gap-4 min-h-screen">

      {/* ====== Top bar ====== */}
      <header className="glass-strong rounded-2xl px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        {/* Left: back + title */}
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/docs"
            className="shrink-0 flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            Docs
          </Link>
          <span className="text-white/10 select-none">|</span>

          {titleEditing ? (
            <input
              className="input !py-1 !px-2 !text-sm min-w-0 w-48"
              value={titleDraft}
              autoFocus
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={saveTitle}
              onKeyDown={(e) => { if (e.key === "Enter") saveTitle(); if (e.key === "Escape") setTitleEditing(false); }}
            />
          ) : (
            <button
              className="group flex items-center gap-1.5 min-w-0 text-left"
              onClick={isOwner ? startTitleEdit : undefined}
              title={isOwner ? "Click to rename" : undefined}
            >
              <span className="truncate text-sm font-semibold text-white">{doc.title}</span>
              {isOwner && (
                <svg className="h-3.5 w-3.5 shrink-0 text-slate-600 opacity-0 group-hover:opacity-100 transition" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                </svg>
              )}
            </button>
          )}
        </div>

        {/* Right: active users + status */}
        <div className="flex items-center gap-3 shrink-0">
          {/* Active users avatars */}
          {activeUsers.length > 0 && (
            <div className="flex items-center -space-x-1.5">
              {activeUsers.slice(0, 5).map((u, i) => (
                <div key={u.socketId || u.userId} title={u.name} className="ring-2 ring-slate-900 rounded-full">
                  <Avatar name={u.name} color={Object.keys({ indigo:1, blue:2, emerald:3, rose:4, amber:5 })[i % 5]} />
                </div>
              ))}
              {activeUsers.length > 5 && (
                <span className="ml-2 text-xs text-slate-500">+{activeUsers.length - 5}</span>
              )}
            </div>
          )}

          {/* Status indicator */}
          <div className="flex items-center gap-1.5">
            {statusKey === "SAVING" && <span className="spinner !w-3.5 !h-3.5" />}
            {statusKey === "EDITING" && (
              <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
            )}
            {(statusKey === "CONNECTED" || statusKey === "SAVED") && (
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
            )}
            {(statusKey === "DISCONNECTED" || statusKey === "ERROR") && (
              <span className="h-2 w-2 rounded-full bg-rose-400" />
            )}
            <span className={`text-xs font-medium ${status.cls}`}>
              {status.label}
            </span>
          </div>
        </div>
      </header>

      {/* ====== Main grid ====== */}
      <div className="flex gap-4 flex-1">

        {/* ====== Editor pane ====== */}
        <div className="flex flex-col flex-1 glass rounded-2xl overflow-hidden doc-shadow">
          {/* Toolbar strip */}
          <div className="flex items-center justify-between border-b border-white/5 px-5 py-2.5">
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span>{wordCount.toLocaleString()} words</span>
              <span>{content.length.toLocaleString()} chars</span>
            </div>

            {/* Live cursors */}
            {cursors.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-600">Live:</span>
                {cursors.map((c, i) => (
                  <span
                    key={c.userId}
                    className="flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                    style={{ background: `${cursorColors[i % cursorColors.length]}22`, color: cursorColors[i % cursorColors.length] }}
                  >
                    <span className="live-dot !w-1.5 !h-1.5" style={{ background: cursorColors[i % cursorColors.length] }} />
                    {c.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Textarea */}
          <div className="flex-1 p-4">
            <textarea
              ref={textareaRef}
              id="doc-editor"
              className="doc-textarea h-full"
              value={content}
              onChange={onChange}
              onSelect={onCursorMove}
              onKeyUp={onCursorMove}
              placeholder="Start writing your document here…"
              readOnly={
                !isOwner &&
                !doc.collaborators?.some(
                  (c) => getId(c.user) === user.id && c.role === "editor"
                )
              }
            />
          </div>
        </div>

        {/* ====== Sidebar ====== */}
        <aside className="flex flex-col gap-3 w-72 shrink-0">

          {/* ---- Tabs ---- */}
          <div className="glass-strong rounded-2xl overflow-hidden flex-1">
            <div className="flex border-b border-white/8">
              {isOwner && (
                <button
                  className={`flex-1 py-3 text-xs font-semibold uppercase tracking-wider transition ${sideTab === "share" ? "text-white border-b-2 border-indigo-500 bg-white/5" : "text-slate-500 hover:text-slate-300"}`}
                  onClick={() => setSideTab("share")}
                >
                  Share
                </button>
              )}
              <button
                className={`flex-1 py-3 text-xs font-semibold uppercase tracking-wider transition ${sideTab === "history" ? "text-white border-b-2 border-indigo-500 bg-white/5" : "text-slate-500 hover:text-slate-300"}`}
                onClick={() => setSideTab("history")}
              >
                History
              </button>
            </div>

            <div className="p-4">
              {/* ======== SHARE TAB ======== */}
              {sideTab === "share" && isOwner && (
                <div className="space-y-5">
                  <form onSubmit={shareDoc} className="space-y-3">
                    <div>
                      <label className="mb-1 block text-xs text-slate-500">Email address</label>
                      <input
                        id="share-email"
                        className="input !text-sm"
                        type="email"
                        placeholder="colleague@example.com"
                        value={shareEmail}
                        onChange={(e) => setShareEmail(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-slate-500">Role</label>
                      <select
                        className="input !text-sm bg-slate-900"
                        value={shareRole}
                        onChange={(e) => setShareRole(e.target.value)}
                      >
                        <option value="viewer">Viewer — read only</option>
                        <option value="editor">Editor — can edit</option>
                      </select>
                    </div>

                    {shareMsg.text && (
                      <p className={`text-xs ${shareMsg.type === "ok" ? "text-emerald-400" : "text-rose-400"}`}>
                        {shareMsg.text}
                      </p>
                    )}

                    <button
                      className="btn-primary w-full text-xs"
                      type="submit"
                      disabled={!shareEmail.trim()}
                    >
                      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                      </svg>
                      Share
                    </button>
                  </form>

                  {/* People with access */}
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-slate-600">
                      People with access
                    </p>
                    <div className="space-y-2.5">
                      {/* Owner row */}
                      <div className="flex items-center gap-2">
                        <Avatar name={doc.owner?.name || "?"} />
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-white/80 truncate">{doc.owner?.name}</p>
                          <p className="text-xs text-slate-600 truncate">{doc.owner?.email}</p>
                        </div>
                        <span className="shrink-0 rounded-full bg-indigo-500/20 px-2 py-0.5 text-xs text-indigo-300 border border-indigo-500/30">
                          Owner
                        </span>
                      </div>

                      {/* Collaborators */}
                      {doc.collaborators?.map((collab) => {
                        const uid = getId(collab.user);
                        const uname = collab.user?.name || "Unknown";
                        const uemail = collab.user?.email || uid;
                        return (
                          <div key={uid} className="flex items-center gap-2 group">
                            <Avatar name={uname} />
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-medium text-white/80 truncate">{uname}</p>
                              <p className="text-xs text-slate-600 truncate">{uemail}</p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <span className={`rounded-full px-2 py-0.5 text-xs ${collab.role === "editor" ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30" : "bg-slate-500/20 text-slate-400 border border-slate-500/30"}`}>
                                {collab.role}
                              </span>
                              <button
                                className="rounded p-0.5 text-slate-700 opacity-0 group-hover:opacity-100 hover:text-rose-400 transition-all"
                                onClick={() => removeCollaborator(uid)}
                                title="Remove"
                              >
                                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                </svg>
                              </button>
                            </div>
                          </div>
                        );
                      })}

                      {doc.collaborators?.length === 0 && (
                        <p className="text-xs italic text-slate-600">No collaborators yet.</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* ======== HISTORY TAB ======== */}
              {sideTab === "history" && (
                <div className="space-y-4">
                  {isOwner && (
                    <button
                      className="btn-ghost w-full text-xs"
                      onClick={saveVersion}
                      disabled={versionLoading}
                    >
                      {versionLoading ? (
                        <><span className="spinner !w-3.5 !h-3.5" /> Saving…</>
                      ) : (
                        <>
                          <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                          </svg>
                          Save snapshot
                        </>
                      )}
                    </button>
                  )}

                  <div className="space-y-2 max-h-[55vh] overflow-y-auto">
                    {(!doc.versions || doc.versions.length === 0) ? (
                      <div className="py-8 text-center">
                        <svg className="mx-auto mb-2 h-8 w-8 text-slate-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        <p className="text-xs italic text-slate-600">No snapshots yet.</p>
                        {isOwner && <p className="mt-1 text-xs text-slate-700">Click "Save snapshot" to capture the current state.</p>}
                      </div>
                    ) : (
                      doc.versions.map((v, idx) => (
                        <div key={v._id} className="flex items-center gap-2 rounded-xl bg-white/4 px-3 py-2.5">
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-slate-300">
                              v{doc.versions.length - idx}
                            </p>
                            <p className="text-xs text-slate-600 truncate">
                              {new Date(v.savedAt).toLocaleString(undefined, {
                                month: "short", day: "numeric",
                                hour: "2-digit", minute: "2-digit",
                              })}
                            </p>
                            <p className="text-xs text-slate-700 truncate">
                              {v.content ? `${v.content.slice(0, 40)}${v.content.length > 40 ? "…" : ""}` : "(empty)"}
                            </p>
                          </div>
                          {isOwner && (
                            <button
                              className="shrink-0 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2 py-1 text-xs text-indigo-400 hover:bg-indigo-500/20 transition"
                              onClick={() => restoreVersion(v._id)}
                            >
                              Restore
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* ---- Doc info card ---- */}
          <div className="glass rounded-2xl p-4 text-xs text-slate-500 space-y-1.5">
            <div className="flex justify-between">
              <span>Owner</span>
              <span className="text-slate-300 font-medium">{doc.owner?.name || "—"}</span>
            </div>
            <div className="flex justify-between">
              <span>Your role</span>
              <span className="text-slate-300 font-medium">
                {isOwner
                  ? "Owner"
                  : doc.collaborators?.find((c) => getId(c.user) === user.id)?.role || "Viewer"}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Updated</span>
              <span className="text-slate-300">
                {new Date(doc.updatedAt).toLocaleDateString(undefined, {
                  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
                })}
              </span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};

export default Editor;
