import { useEffect, useState, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../api";

/* ---- helpers ---- */
const getId = (field) => {
  if (!field) return "";
  if (typeof field === "object" && field._id) return field._id.toString();
  return field.toString();
};

const Avatar = ({ name, size = "sm" }) => {
  const letter = (name || "?")[0].toUpperCase();
  const colors = [
    "from-indigo-500 to-violet-600",
    "from-blue-500 to-cyan-500",
    "from-emerald-500 to-teal-600",
    "from-amber-500 to-orange-600",
    "from-rose-500 to-pink-600",
  ];
  const color = colors[letter.charCodeAt(0) % colors.length];
  const cls = size === "sm" ? "h-7 w-7 text-xs" : "h-9 w-9 text-sm";
  return (
    <span className={`${cls} ${color} inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-semibold text-white`}>
      {letter}
    </span>
  );
};

const Dashboard = () => {
  const navigate = useNavigate();
  const [docs, setDocs] = useState([]);
  const [title, setTitle] = useState("");
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [fetchError, setFetchError] = useState("");
  const [createError, setCreateError] = useState("");
  const [deletingId, setDeletingId] = useState(null);

  const user = JSON.parse(localStorage.getItem("user") || "{}");

  const fetchDocs = useCallback(async () => {
    setFetchError("");
    setFetching(true);
    try {
      const { data } = await api.get("/api/docs");
      setDocs(data);
    } catch (err) {
      setFetchError(err.response?.data?.message || "Failed to load documents");
    } finally {
      setFetching(false);
    }
  }, []);

  useEffect(() => {
    fetchDocs();
  }, [fetchDocs]);

  const createDoc = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    setCreateError("");
    setLoading(true);
    try {
      const { data } = await api.post("/api/docs", { title });
      navigate(`/docs/${data._id}`);
    } catch (err) {
      setCreateError(err.response?.data?.message || "Failed to create document");
      setLoading(false);
    }
  };

  const deleteDoc = async (e, docId) => {
    e.preventDefault();
    e.stopPropagation();
    if (!window.confirm("Delete this document permanently?")) return;
    setDeletingId(docId);
    try {
      await api.delete(`/api/docs/${docId}`);
      setDocs((prev) => prev.filter((d) => d._id !== docId));
    } catch (err) {
      alert(err.response?.data?.message || "Delete failed");
    } finally {
      setDeletingId(null);
    }
  };

  const logout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    navigate("/login");
  };

  const myDocs = docs.filter((d) => getId(d.owner) === user.id);
  const sharedDocs = docs.filter((d) => getId(d.owner) !== user.id);

  const DocCard = ({ doc }) => {
    const isOwner = getId(doc.owner) === user.id;
    const collab = doc.collaborators?.find(
      (c) => getId(c.user) === user.id
    );
    const role = isOwner ? "Owner" : collab?.role || "Viewer";
    const roleBadge =
      role === "Owner"
        ? "bg-indigo-500/20 text-indigo-300 border border-indigo-500/30"
        : role === "editor"
        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
        : "bg-slate-500/20 text-slate-400 border border-slate-500/30";

    return (
      <Link
        to={`/docs/${doc._id}`}
        className="group glass rounded-2xl p-5 flex flex-col gap-3 cursor-pointer transition-all duration-200 hover:-translate-y-0.5 hover:bg-white/8 hover:border-white/15 hover:shadow-xl hover:shadow-black/30"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500/20 to-violet-500/20 border border-indigo-500/20">
              <svg className="h-5 w-5 text-indigo-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            </div>
            <h2 className="text-sm font-semibold text-white/90 truncate leading-snug">
              {doc.title}
            </h2>
          </div>

          {isOwner && (
            <button
              className="shrink-0 rounded-lg p-1.5 text-slate-600 opacity-0 group-hover:opacity-100 hover:bg-rose-500/15 hover:text-rose-400 transition-all"
              onClick={(e) => deleteDoc(e, doc._id)}
              title="Delete document"
              disabled={deletingId === doc._id}
            >
              {deletingId === doc._id ? (
                <span className="spinner !w-4 !h-4" />
              ) : (
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M9 7h6m2 0H7m2-3h6a1 1 0 011 1v1H8V5a1 1 0 011-1z" />
                </svg>
              )}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${roleBadge}`}>
            {role}
          </span>
          {doc.collaborators?.length > 0 && (
            <span className="text-xs text-slate-500">
              {doc.collaborators.length} collaborator{doc.collaborators.length > 1 ? "s" : ""}
            </span>
          )}
          <span className="ml-auto text-xs text-slate-600">
            {new Date(doc.updatedAt).toLocaleDateString(undefined, {
              day: "numeric", month: "short",
            })}
          </span>
        </div>
      </Link>
    );
  };

  return (
    <div className="space-y-8">
      {/* ---- Topbar ---- */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600">
            <svg className="h-5 w-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">CollabDocs</h1>
            <p className="text-xs text-slate-500">Real-time collaborative editor</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="glass flex items-center gap-2.5 rounded-xl px-3 py-2">
            <Avatar name={user.name} />
            <div className="text-right">
              <p className="text-xs font-medium text-white">{user.name}</p>
              <p className="text-xs text-slate-500">{user.email}</p>
            </div>
          </div>
          <button className="btn-ghost" onClick={logout}>
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            Logout
          </button>
        </div>
      </header>

      {/* ---- Create document ---- */}
      <form
        onSubmit={createDoc}
        className="glass-strong rounded-2xl p-5"
      >
        <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-slate-500">
          New document
        </p>
        <div className="flex gap-3">
          <input
            id="new-doc-title"
            className="input flex-1"
            placeholder="Document title…"
            value={title}
            onChange={(e) => { setTitle(e.target.value); setCreateError(""); }}
          />
          <button
            className="btn-primary shrink-0 px-6"
            type="submit"
            disabled={loading || !title.trim()}
            id="create-doc-btn"
          >
            {loading ? <span className="spinner" /> : (
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
            )}
            {loading ? "Creating…" : "Create"}
          </button>
        </div>
        {createError && (
          <p className="mt-2 text-xs text-rose-400">{createError}</p>
        )}
      </form>

      {/* ---- Error / Loading ---- */}
      {fetchError && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3">
          <p className="text-sm text-rose-300">{fetchError}</p>
          <button className="text-xs font-medium text-rose-300 underline" onClick={fetchDocs}>
            Retry
          </button>
        </div>
      )}

      {fetching && (
        <div className="flex items-center justify-center py-16">
          <span className="spinner !w-8 !h-8" />
        </div>
      )}

      {/* ---- My documents ---- */}
      {!fetching && myDocs.length > 0 && (
        <section>
          <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-slate-500">
            My documents ({myDocs.length})
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {myDocs.map((doc) => <DocCard key={doc._id} doc={doc} />)}
          </div>
        </section>
      )}

      {/* ---- Shared with me ---- */}
      {!fetching && sharedDocs.length > 0 && (
        <section>
          <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-slate-500">
            Shared with me ({sharedDocs.length})
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {sharedDocs.map((doc) => <DocCard key={doc._id} doc={doc} />)}
          </div>
        </section>
      )}

      {/* ---- Empty state ---- */}
      {!fetching && docs.length === 0 && !fetchError && (
        <div className="glass rounded-2xl py-20 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-500/10">
            <svg className="h-8 w-8 text-indigo-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
          </div>
          <h2 className="text-lg font-semibold text-white">No documents yet</h2>
          <p className="mt-1 text-sm text-slate-500">
            Create your first document and invite collaborators.
          </p>
        </div>
      )}
    </div>
  );
};

export default Dashboard;
