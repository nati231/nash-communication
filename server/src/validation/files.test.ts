import { describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

import {
  ALLOWED_TYPES,
  MAX_FILE_SIZE,
  cleanFileName,
  fileTypeProblem,
  resolveStoredPath,
} from "./files.js";

const NOT_ALLOWED = "This file type is not allowed.";
const MISMATCH = "The file's type does not match its extension.";

// What a browser sends for a name, as the upload parser reads it (as latin1).
function asParserSeesIt(name: string) {
  return Buffer.from(name, "utf8").toString("latin1");
}

describe("the rules for files", () => {
  it("limits files to 10 MB", () => {
    assert.equal(MAX_FILE_SIZE, 10 * 1024 * 1024);
  });

  it("allows exactly these extensions", () => {
    assert.deepEqual(Object.keys(ALLOWED_TYPES).sort(), [
        
      ".csv",
      ".doc",
      ".docx",
      ".gif",
      ".jpeg",
      ".jpg",
      ".pdf",
      ".png",
      ".ppt",
      ".pptx",
      ".txt",
      ".webp",
      ".xls",
      ".xlsx",
      ".zip",
    ]);
  });
});

describe("cleanFileName", () => {
  it("keeps an ordinary name", () => {
    assert.equal(cleanFileName("report.pdf"), "report.pdf");
    assert.equal(cleanFileName("My notes (v2).txt"), "My notes (v2).txt");
  });

  it("turns slashes into underscores, so a name cannot point at a folder", () => {
    assert.equal(cleanFileName("../../etc/passwd"), ".._.._etc_passwd");
    assert.equal(cleanFileName("..\\..\\secret.txt"), ".._.._secret.txt");
    assert.equal(cleanFileName("folder/file.pdf"), "folder_file.pdf");
  });

  it("removes quotation marks, which could break a download header", () => {
    assert.equal(cleanFileName('a"b.txt'), "ab.txt");
  });

  it("removes control characters", () => {
    assert.equal(cleanFileName("a\u0000b.txt"), "ab.txt");
    assert.equal(cleanFileName("a\r\nb.txt"), "ab.txt");
    assert.equal(cleanFileName("a\u007fb.txt"), "ab.txt");
  });

  it("trims spaces around the name", () => {
    assert.equal(cleanFileName("  a.txt  "), "a.txt");
  });

  it("falls back to 'file' when nothing is left", () => {
    for (const name of ["", "   ", "\u0001\u0002", '"', '""']) {
      assert.equal(cleanFileName(name), "file");
    }
  });

  it("repairs names that arrive garbled (UTF-8 read as latin1)", () => {
    for (const name of ["résumé.pdf", "ሰላም.txt", "文档.docx"]) {
      assert.equal(cleanFileName(asParserSeesIt(name)), name);
    }
  });

  it("cuts long names to 150 characters and keeps the extension", () => {
    const long = "a".repeat(200) + ".pdf";
    const result = cleanFileName(long);

    assert.equal(result.length, 150);
    assert.ok(result.endsWith(".pdf"));
  });

  it("leaves a name of exactly 150 characters alone", () => {
    const name = "a".repeat(146) + ".pdf";

    assert.equal(name.length, 150);
    assert.equal(cleanFileName(name), name);
  });

  it("keeps even a huge extension within 150 characters", () => {
    const result = cleanFileName("a." + "b".repeat(300));

    assert.equal(result.length, 150);
  });
});

describe("fileTypeProblem: what is allowed", () => {
  it("accepts the common types with the content type browsers send", () => {
    const accepted: [string, string][] = [
      ["photo.jpg", "image/jpeg"],
      ["photo.jpeg", "image/jpeg"],
      ["image.png", "image/png"],
      ["anim.gif", "image/gif"],
      ["pic.webp", "image/webp"],
      ["paper.pdf", "application/pdf"],
      ["notes.txt", "text/plain"],
      ["data.csv", "text/csv"],
      ["data.csv", "application/vnd.ms-excel"],
      ["old.doc", "application/msword"],
      [
        "new.docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ],
      ["old.xls", "application/vnd.ms-excel"],
      [
        "new.xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ],
      ["old.ppt", "application/vnd.ms-powerpoint"],
      [
        "new.pptx",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      ],
      ["bundle.zip", "application/zip"],
      ["bundle.zip", "application/x-zip-compressed"],
    ];

    for (const [name, mimeType] of accepted) {
      assert.equal(fileTypeProblem(name, mimeType), null, name);
    }
  });

  it("does not care about capital letters in the extension", () => {
    assert.equal(fileTypeProblem("PHOTO.JPG", "image/jpeg"), null);
    assert.equal(fileTypeProblem("Report.PdF", "application/pdf"), null);
  });

  it("judges a file by its last extension", () => {
    // This really is a text file, whatever the first part of the name says.
    assert.equal(fileTypeProblem("evil.exe.txt", "text/plain"), null);
  });

  it("accepts garbled non-English names with an allowed extension", () => {
    assert.equal(
      fileTypeProblem(asParserSeesIt("ሰላም.txt"), "text/plain"),
      null,
    );
  });
});

describe("fileTypeProblem: what is refused", () => {
  it("refuses programs, scripts and web pages", () => {
    const refused = [
      "setup.exe",
      "run.bat",
      "run.cmd",
      "script.ps1",
      "script.sh",
      "script.js",
      "page.html",
      "page.htm",
      "logo.svg",
      "index.php",
      "lib.dll",
      "installer.msi",
      "app.jar",
      "macro.vbs",
    ];

    for (const name of refused) {
      assert.equal(fileTypeProblem(name, "application/octet-stream"), NOT_ALLOWED, name);
    }
  });

  it("refuses files with no usable extension", () => {
    for (const name of ["README", ".bashrc", "file.", "archive.tar.gz", ""]) {
      assert.equal(fileTypeProblem(name, "text/plain"), NOT_ALLOWED, name);
    }
  });

  it("judges a disguised program by its real extension", () => {
    assert.equal(fileTypeProblem("report.pdf.exe", "application/pdf"), NOT_ALLOWED);
  });

  it("does not let a path trick hide the real extension", () => {
    assert.equal(fileTypeProblem("../../run.exe", "text/plain"), NOT_ALLOWED);
    assert.equal(fileTypeProblem("..\\run.bat", "text/plain"), NOT_ALLOWED);
  });

  it("refuses a file whose content type does not match its extension", () => {
    assert.equal(fileTypeProblem("paper.pdf", "text/html"), MISMATCH);
    assert.equal(fileTypeProblem("image.png", "application/pdf"), MISMATCH);
    assert.equal(fileTypeProblem("notes.txt", ""), MISMATCH);
    assert.equal(fileTypeProblem("bundle.zip", "application/octet-stream"), MISMATCH);
  });
});

describe("resolveStoredPath", () => {
  const uploadDir = path.resolve("test-sandbox", "uploads");

  it("returns the path of a normal stored file", () => {
    assert.equal(
      resolveStoredPath(uploadDir, "8f14e45f-ceea-467a-9575-bc0f1a3c0e7a"),
      path.join(uploadDir, "8f14e45f-ceea-467a-9575-bc0f1a3c0e7a"),
    );
  });

  it("refuses names that climb out of the uploads folder", () => {
    assert.equal(resolveStoredPath(uploadDir, "../secret"), null);
    assert.equal(resolveStoredPath(uploadDir, "../../etc/passwd"), null);
  });

  it("refuses an absolute path", () => {
    assert.equal(resolveStoredPath(uploadDir, path.resolve("elsewhere", "x")), null);
  });

  it("refuses a sibling folder whose name starts the same way", () => {
    assert.equal(resolveStoredPath(uploadDir, "../uploads-evil/a"), null);
  });

  it("refuses an empty name and the folder itself", () => {
    assert.equal(resolveStoredPath(uploadDir, ""), null);
    assert.equal(resolveStoredPath(uploadDir, "."), null);
  });
});