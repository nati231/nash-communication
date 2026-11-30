import path from "node:path";

// Rules for uploaded files. These are plain functions with no server or
// database code, so tests can run them directly.

export const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
export const MAX_NAME_LENGTH = 150;

// Allowed extensions and the content types a browser may send for each.
// Executables, scripts and SVG (which can contain scripts) are not on the list.
export const ALLOWED_TYPES: Record<string, string[]> = {
  ".jpg": ["image/jpeg"],
  ".jpeg": ["image/jpeg"],
  ".png": ["image/png"],
  ".gif": ["image/gif"],
  ".webp": ["image/webp"],
  ".pdf": ["application/pdf"],
  ".txt": ["text/plain"],
  ".csv": ["text/csv", "application/vnd.ms-excel"],
  ".doc": ["application/msword"],
  ".docx": [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
  ".xls": ["application/vnd.ms-excel"],
  ".xlsx": [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ],
  ".ppt": ["application/vnd.ms-powerpoint"],
  ".pptx": [
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ],
  ".zip": ["application/zip", "application/x-zip-compressed"],
};

// Browsers send file names as UTF-8, but the upload parser reads them as
// latin1, which garbles non-English names. This undoes that, then cleans the
// name so it is safe to show and to use in a download header.
export function cleanFileName(rawName: string): string {
  const decoded = Buffer.from(rawName, "latin1").toString("utf8");

  const cleaned = decoded
    .replace(/[\\/]/g, "_")
    .replace(/[\u0000-\u001f\u007f"]/g, "")
    .trim();

  const base = cleaned || "file";

  if (base.length <= MAX_NAME_LENGTH) return base;

  const ext = path.extname(base).slice(0, 12);
  return base.slice(0, MAX_NAME_LENGTH - ext.length) + ext;
}

// Why a file cannot be uploaded, judged from its name and the content type the
// browser sent, or null if it can.
export function fileTypeProblem(
  rawName: string,
  mimeType: string,
): string | null {
  const name = cleanFileName(rawName);
  const extension = path.extname(name).toLowerCase();
  const allowedMimeTypes = ALLOWED_TYPES[extension];

  if (!allowedMimeTypes) {
    return "This file type is not allowed.";
  }

  if (!allowedMimeTypes.includes(mimeType)) {
    return "The file's type does not match its extension.";
  }

  return null;
}

// The full path of a stored file, or null if it would fall outside the uploads
// folder. The stored name is a random ID we created, but this makes sure a
// damaged database row can never point somewhere else on the disk.
export function resolveStoredPath(
  uploadDir: string,
  storedName: string,
): string | null {
  const fullPath = path.resolve(uploadDir, storedName);

  if (!fullPath.startsWith(uploadDir + path.sep)) return null;

  return fullPath;
}