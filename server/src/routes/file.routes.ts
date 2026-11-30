import { Router, type NextFunction, type Response } from "express";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

import { prisma } from "../config/prisma.js";
import {
  authenticate,
  type AuthenticatedRequest,
} from "../middleware/auth.middleware.js";
import {
  MAX_FILE_SIZE,
  cleanFileName,
  fileTypeProblem,
  resolveStoredPath,
} from "../validation/files.js";

// Mounted by meeting.routes.ts at /api/meetings/:meetingId/files
const router = Router({ mergeParams: true });

// Files are kept in server/uploads (relative to where the server is started).
const UPLOAD_DIR = path.resolve(process.cwd(), "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

class UploadRejectedError extends Error {}

function paramOf(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return String(value[0] ?? "").trim();
  return "";
}

async function removeStoredFile(storedName: string) {
  try {
    await fs.promises.unlink(path.join(UPLOAD_DIR, storedName));
  } catch {
    // Already gone, nothing more to do.
  }
}

// Stops the request before anything happens unless the meeting exists and the
// person is its host or has been let in by the host. Runs after authenticate,
// and before the upload is received, so a refused person's file is never saved.
async function requireMeetingAccess(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    const meetingId = paramOf(req.params["meetingId"]);
    const userId = req.user?.userId;

    if (!meetingId) {
      return res.status(400).json({
        success: false,
        message: "A meeting ID is required",
      });
    }

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authorization token is required",
      });
    }

    const meeting = await prisma.orm.public.Meeting.first({
      id: meetingId,
    });

    if (!meeting) {
      return res.status(404).json({
        success: false,
        message: "Meeting not found",
      });
    }

    if (String(meeting.hostId) === userId) {
      return next();
    }

    // The row that comes back is checked again, so an unexpected lookup
    // result refuses the person instead of letting them in.
    const row = await prisma.orm.public.MeetingParticipant.first({
      meetingId,
      userId,
    });

    const admitted =
      !!row &&
      String(row.meetingId) === meetingId &&
      String(row.userId) === userId;

    if (!admitted) {
      return res.status(403).json({
        success: false,
        message: "You haven't been let into this meeting.",
      });
    }

    return next();
  } catch (error) {
    console.error("Meeting access check failed:", error);

    return res.status(500).json({
      success: false,
      message: "Could not check your access to the meeting",
    });
  }
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    // A random name, so what the uploader typed never decides where it is saved.
    filename: (_req, _file, cb) => cb(null, randomUUID()),
  }),
  limits: { fileSize: MAX_FILE_SIZE, files: 1 },
  fileFilter: (_req, file, cb) => {
    const problem = fileTypeProblem(file.originalname, file.mimetype);

    if (problem) {
      return cb(new UploadRejectedError(problem));
    }

    return cb(null, true);
  },
});

// GET /api/meetings/:meetingId/files
// Lists the files shared in this meeting, oldest first.
router.get(
  "/",
  authenticate,
  requireMeetingAccess,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const meetingId = paramOf(req.params["meetingId"]);

      const records = await prisma.orm.public.File.all();

      const files = records
        .filter((record) => String(record.meetingId) === meetingId)
        .sort(
          (a, b) =>
            new Date(String(a.createdAt)).getTime() -
            new Date(String(b.createdAt)).getTime(),
        )
        .map((record) => ({
          id: record.id,
          meetingId: record.meetingId,
          uploaderId: record.uploaderId,
          originalName: record.originalName,
          mimeType: record.mimeType,
          size: record.size,
          createdAt: record.createdAt,
        }));

      return res.json({ success: true, files });
    } catch (error) {
      console.error("Listing files failed:", error);

      return res.status(500).json({
        success: false,
        message: "Could not load the files",
      });
    }
  },
);

// GET /api/meetings/:meetingId/files/:fileId
// Sends the file as a download, under the name the uploader gave it.
router.get(
  "/:fileId",
  authenticate,
  requireMeetingAccess,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const meetingId = paramOf(req.params["meetingId"]);
      const fileId = paramOf(req.params["fileId"]);

      if (!fileId) {
        return res.status(400).json({
          success: false,
          message: "A file ID is required",
        });
      }

      const record = await prisma.orm.public.File.first({ id: fileId });

      // A file from another meeting is reported as missing, not forbidden,
      // so it does not confirm that the file exists.
      if (!record || String(record.meetingId) !== meetingId) {
        return res.status(404).json({
          success: false,
          message: "File not found",
        });
      }

      const fullPath = resolveStoredPath(
        UPLOAD_DIR,
        String(record.storedName),
      );

      if (!fullPath) {
        return res.status(404).json({
          success: false,
          message: "File not found",
        });
      }

      res.setHeader("X-Content-Type-Options", "nosniff");

      return res.download(fullPath, String(record.originalName), (error) => {
        if (error && !res.headersSent) {
          res.status(404).json({
            success: false,
            message: "The file is no longer available",
          });
        }
      });
    } catch (error) {
      console.error("Download failed:", error);

      return res.status(500).json({
        success: false,
        message: "Could not download the file",
      });
    }
  },
);

// POST /api/meetings/:meetingId/files   (form field name: "file")
router.post("/", authenticate, requireMeetingAccess, (req: AuthenticatedRequest, res: Response) => {
  upload.single("file")(req, res, async (uploadError: unknown) => {
    if (uploadError) {
      if (uploadError instanceof multer.MulterError) {
        if (uploadError.code === "LIMIT_FILE_SIZE") {
          return res.status(413).json({
            success: false,
            message: "File is too large. The limit is 10 MB.",
          });
        }

        return res.status(400).json({
          success: false,
          message: 'Send exactly one file in the "file" field.',
        });
      }

      if (uploadError instanceof UploadRejectedError) {
        return res.status(400).json({
          success: false,
          message: uploadError.message,
        });
      }

      console.error("Upload failed:", uploadError);

      return res.status(500).json({
        success: false,
        message: "Upload failed",
      });
    }

    const file = req.file;

    if (!file) {
      return res.status(400).json({
        success: false,
        message: "No file was uploaded",
      });
    }

    const userId = req.user?.userId;

    if (!userId) {
      await removeStoredFile(file.filename);

      return res.status(401).json({
        success: false,
        message: "Authorization token is required",
      });
    }

    if (file.size === 0) {
      await removeStoredFile(file.filename);

      return res.status(400).json({
        success: false,
        message: "The file is empty",
      });
    }

    try {
      const record = await prisma.orm.public.File.create({
        meetingId: paramOf(req.params["meetingId"]),
        uploaderId: userId,
        originalName: cleanFileName(file.originalname),
        storedName: file.filename,
        mimeType: file.mimetype,
        size: file.size,
      });

      // The stored name stays on the server and is never sent to the browser.
      return res.status(201).json({
        success: true,
        message: "File uploaded",
        file: {
          id: record.id,
          meetingId: record.meetingId,
          uploaderId: record.uploaderId,
          originalName: record.originalName,
          mimeType: record.mimeType,
          size: record.size,
          createdAt: record.createdAt,
        },
      });
    } catch (error) {
      console.error("Saving file record failed:", error);
      await removeStoredFile(file.filename);

      return res.status(500).json({
        success: false,
        message: "Could not save the file",
      });
    }
  });
});

export default router;