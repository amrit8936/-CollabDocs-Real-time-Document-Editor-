const mongoose = require("mongoose");
const Document = require("../models/Document");
const User = require("../models/User");

/**
 * Safely extract a string ID from either a populated Mongoose document
 * (has ._id) or a raw ObjectId / string.
 */
const getId = (field) => {
  if (!field) return "";
  if (typeof field === "object" && field._id) return field._id.toString(); // populated
  return field.toString(); // ObjectId or string
};

const canView = (doc, userId) => {
  if (getId(doc.owner) === userId) return true;
  return doc.collaborators.some((c) => getId(c.user) === userId);
};

const canEdit = (doc, userId) => {
  if (getId(doc.owner) === userId) return true;
  return doc.collaborators.some(
    (c) => getId(c.user) === userId && c.role === "editor"
  );
};

/* ------------------------------------------------------------------ */
/*  Route Handlers                                                      */
/* ------------------------------------------------------------------ */

const listDocs = async (req, res) => {
  try {
    const userId = req.user.id;
    const docs = await Document.find({
      $or: [{ owner: userId }, { "collaborators.user": userId }],
    })
      .sort({ updatedAt: -1 })
      .select("title owner collaborators updatedAt")
      .populate("owner", "name email");

    return res.json(docs);
  } catch (err) {
    return res.status(500).json({ message: err.message || "Server error" });
  }
};

const createDoc = async (req, res) => {
  try {
    const { title } = req.body;
    if (!title || !title.trim()) {
      return res.status(400).json({ message: "Title is required" });
    }

    const doc = await Document.create({
      title: title.trim(),
      owner: req.user.id,
      content: "",
    });

    return res.status(201).json(doc);
  } catch (err) {
    return res.status(500).json({ message: err.message || "Server error" });
  }
};

const getDoc = async (req, res) => {
  try {
    const doc = await Document.findById(req.params.id)
      .populate("owner", "name email")
      .populate("collaborators.user", "name email");

    if (!doc) {
      return res.status(404).json({ message: "Document not found" });
    }

    // Use getId() — handles both populated and raw-ObjectId owner field
    if (!canView(doc, req.user.id)) {
      return res.status(403).json({ message: "Access denied" });
    }

    return res.json(doc);
  } catch (err) {
    return res.status(500).json({ message: err.message || "Server error" });
  }
};

const updateDoc = async (req, res) => {
  try {
    // Fetch WITHOUT populate so canEdit comparison works on raw ObjectIds
    const doc = await Document.findById(req.params.id);
    if (!doc) {
      return res.status(404).json({ message: "Document not found" });
    }

    if (!canEdit(doc, req.user.id)) {
      return res.status(403).json({ message: "Edit permission required" });
    }

    const { title, content } = req.body;
    if (typeof title === "string" && title.trim()) doc.title = title.trim();
    if (typeof content === "string") doc.content = content;
    await doc.save();

    return res.json(doc);
  } catch (err) {
    return res.status(500).json({ message: err.message || "Server error" });
  }
};

const deleteDoc = async (req, res) => {
  try {
    const doc = await Document.findById(req.params.id);
    if (!doc) {
      return res.status(404).json({ message: "Document not found" });
    }

    if (doc.owner.toString() !== req.user.id) {
      return res.status(403).json({ message: "Only owner can delete" });
    }

    await doc.deleteOne();
    return res.json({ message: "Deleted" });
  } catch (err) {
    return res.status(500).json({ message: err.message || "Server error" });
  }
};

const shareDoc = async (req, res) => {
  try {
    const { email, role } = req.body;

    if (!email) {
      return res.status(400).json({ message: "Email required" });
    }

    const doc = await Document.findById(req.params.id);
    if (!doc) {
      return res.status(404).json({ message: "Document not found" });
    }

    if (doc.owner.toString() !== req.user.id) {
      return res.status(403).json({ message: "Only owner can share" });
    }

    const targetUser = await User.findOne({ email: email.toLowerCase().trim() });
    if (!targetUser) {
      return res.status(404).json({ message: "No user found with that email" });
    }

    if (targetUser._id.toString() === doc.owner.toString()) {
      return res.status(400).json({ message: "Owner already has full access" });
    }

    const normalizedRole = role === "editor" ? "editor" : "viewer";
    const existing = doc.collaborators.find(
      (c) => c.user.toString() === targetUser._id.toString()
    );

    if (existing) {
      existing.role = normalizedRole;
    } else {
      doc.collaborators.push({ user: targetUser._id, role: normalizedRole });
    }

    await doc.save();
    await doc.populate("owner", "name email");
    await doc.populate("collaborators.user", "name email");

    return res.json(doc);
  } catch (err) {
    return res.status(500).json({ message: err.message || "Server error" });
  }
};

const removeCollaborator = async (req, res) => {
  try {
    const doc = await Document.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: "Document not found" });

    if (doc.owner.toString() !== req.user.id) {
      return res.status(403).json({ message: "Only owner can remove collaborators" });
    }

    doc.collaborators = doc.collaborators.filter(
      (c) => c.user.toString() !== req.params.userId
    );
    await doc.save();
    await doc.populate("owner", "name email");
    await doc.populate("collaborators.user", "name email");
    return res.json(doc);
  } catch (err) {
    return res.status(500).json({ message: err.message || "Server error" });
  }
};

const saveVersion = async (req, res) => {
  try {
    const doc = await Document.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: "Document not found" });

    if (!canEdit(doc, req.user.id)) {
      return res.status(403).json({ message: "Edit permission required" });
    }

    doc.versions.unshift({
      content: doc.content,
      savedBy: new mongoose.Types.ObjectId(req.user.id),
    });
    doc.versions = doc.versions.slice(0, 20);
    await doc.save();

    return res.json(doc.versions);
  } catch (err) {
    return res.status(500).json({ message: err.message || "Server error" });
  }
};

const restoreVersion = async (req, res) => {
  try {
    const doc = await Document.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: "Document not found" });

    if (!canEdit(doc, req.user.id)) {
      return res.status(403).json({ message: "Edit permission required" });
    }

    const version = doc.versions.id(req.params.versionId);
    if (!version) return res.status(404).json({ message: "Version not found" });

    doc.content = version.content;
    await doc.save();

    return res.json(doc);
  } catch (err) {
    return res.status(500).json({ message: err.message || "Server error" });
  }
};

module.exports = {
  listDocs,
  createDoc,
  getDoc,
  updateDoc,
  deleteDoc,
  shareDoc,
  removeCollaborator,
  saveVersion,
  restoreVersion,
  canView,
  canEdit,
  getId,
};
