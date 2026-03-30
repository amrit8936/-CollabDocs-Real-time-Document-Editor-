const express = require("express");
const auth = require("../middleware/auth");
const {
  listDocs,
  createDoc,
  getDoc,
  updateDoc,
  deleteDoc,
  shareDoc,
  removeCollaborator,
  saveVersion,
  restoreVersion,
} = require("../controllers/docController");

const router = express.Router();

router.use(auth);

router.get("/", listDocs);
router.post("/", createDoc);
router.get("/:id", getDoc);
router.put("/:id", updateDoc);
router.delete("/:id", deleteDoc);
router.post("/:id/share", shareDoc);
router.delete("/:id/collaborators/:userId", removeCollaborator);
router.post("/:id/versions", saveVersion);
router.post("/:id/restore/:versionId", restoreVersion);

module.exports = router;
