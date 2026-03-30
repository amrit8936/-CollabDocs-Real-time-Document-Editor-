const http = require("http");
const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const connectDB = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const docRoutes = require("./routes/docRoutes");
const Document = require("./models/Document");
const { canView, canEdit, getId } = require("./controllers/docController");

dotenv.config();

const app = express();
app.use(express.json({ limit: "5mb" }));
app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN || "http://localhost:5173",
    credentials: true,
  })
);

app.get("/", (_req, res) => res.json({ status: "ok" }));
app.use("/api/auth", authRoutes);
app.use("/api/docs", docRoutes);

/* ------------------------------------------------------------------ */
/*  Socket.io                                                           */
/* ------------------------------------------------------------------ */
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_ORIGIN || "http://localhost:5173",
    methods: ["GET", "POST"],
  },
});

// Auth middleware for socket
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(new Error("Unauthorized"));
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    socket.user = { id: payload.id, name: payload.name, email: payload.email };
    return next();
  } catch {
    return next(new Error("Unauthorized"));
  }
});

// Track active users per document room: Map<docId, Map<socketId, {userId, name}>>
const roomUsers = new Map();

io.on("connection", (socket) => {
  /* ---- join-doc ---- */
  socket.on("join-doc", async ({ docId }) => {
    try {
      const doc = await Document.findById(docId);
      if (!doc) {
        socket.emit("error-message", "Document not found");
        return;
      }
      // canView works on un-populated doc (raw ObjectIds)
      if (!canView(doc, socket.user.id)) {
        socket.emit("error-message", "Access denied");
        return;
      }

      socket.join(docId);

      // Track room users
      if (!roomUsers.has(docId)) roomUsers.set(docId, new Map());
      roomUsers.get(docId).set(socket.id, {
        userId: socket.user.id,
        name: socket.user.name,
      });

      // Send current content to the joining user
      socket.emit("doc-sync", {
        content: doc.content,
        updatedAt: doc.updatedAt,
        activeUsers: Array.from(roomUsers.get(docId).values()),
      });

      // Notify others
      socket.to(docId).emit("user-joined", {
        userId: socket.user.id,
        name: socket.user.name,
        socketId: socket.id,
      });
    } catch (err) {
      socket.emit("error-message", err.message || "Server error");
    }
  });

  /* ---- doc-change (broadcast edits) ---- */
  socket.on("doc-change", ({ docId, content }) => {
    if (!docId) return;
    socket.to(docId).emit("doc-update", {
      content,
      userId: socket.user.id,
    });
  });

  /* ---- save-doc (auto-save via socket) ---- */
  socket.on("save-doc", async ({ docId, content }) => {
    try {
      const doc = await Document.findById(docId);
      if (!doc) return;
      if (!canEdit(doc, socket.user.id)) return;
      doc.content = content;
      await doc.save();
      socket.emit("doc-saved", { updatedAt: doc.updatedAt });
    } catch (err) {
      console.error("save-doc error:", err.message);
    }
  });

  /* ---- cursor-change ---- */
  socket.on("cursor-change", ({ docId, cursor }) => {
    if (!docId) return;
    socket.to(docId).emit("cursor-update", {
      cursor,
      userId: socket.user.id,
      name: socket.user.name,
      socketId: socket.id,
    });
  });

  /* ---- disconnecting: clean up room tracking ---- */
  socket.on("disconnecting", () => {
    for (const room of socket.rooms) {
      if (room === socket.id) continue; // skip personal room
      const users = roomUsers.get(room);
      if (users) {
        users.delete(socket.id);
        if (users.size === 0) roomUsers.delete(room);
      }
      socket.to(room).emit("user-left", {
        userId: socket.user.id,
        name: socket.user.name,
        socketId: socket.id,
      });
    }
  });
});

/* ------------------------------------------------------------------ */
/*  Start                                                               */
/* ------------------------------------------------------------------ */
const PORT = process.env.PORT || 5000;

const start = async () => {
  await connectDB();
  server.listen(PORT, () => {
    console.log(`✅ Server running on port ${PORT}`);
  });
};

start();
