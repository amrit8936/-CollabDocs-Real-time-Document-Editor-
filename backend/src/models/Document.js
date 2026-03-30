const mongoose = require("mongoose");

const collaboratorSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    role: { type: String, enum: ["viewer", "editor"], default: "viewer" },
  },
  { _id: false }
);

const versionSchema = new mongoose.Schema(
  {
    content: { type: String, required: true },
    savedAt: { type: Date, default: Date.now },
    savedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { _id: true }
);

const documentSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    content: { type: String, default: "" },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    collaborators: { type: [collaboratorSchema], default: [] },
    versions: { type: [versionSchema], default: [] },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Document", documentSchema);
