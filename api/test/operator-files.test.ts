import { describe, expect, it } from "vitest";
import {
  cleanFileName,
  contentDisposition,
  detectDocumentType,
} from "../src/modules/operators/files.js";
import { MemoryFileStore } from "../src/lib/storage.js";

describe("detectDocumentType", () => {
  it("recognises PDF, PNG and JPEG by their first bytes", () => {
    expect(detectDocumentType(Buffer.from("%PDF-1.7\n..."))?.contentType).toBe("application/pdf");
    expect(
      detectDocumentType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))
        ?.contentType,
    ).toBe("image/png");
    expect(detectDocumentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]))?.contentType).toBe(
      "image/jpeg",
    );
  });

  it("refuses anything else, whatever it is called", () => {
    expect(detectDocumentType(Buffer.from("<html><script>alert(1)</script>"))).toBeNull();
    expect(detectDocumentType(Buffer.from("MZ\x90\x00"))).toBeNull(); // Windows program
    expect(detectDocumentType(Buffer.from("PK\x03\x04"))).toBeNull(); // zip, docx
    expect(detectDocumentType(Buffer.from("%PD"))).toBeNull(); // too short
    expect(detectDocumentType(Buffer.alloc(0))).toBeNull();
  });
});

describe("cleanFileName", () => {
  it("drops folders and unsafe characters", () => {
    expect(cleanFileName("C:\\Users\\ama\\licence.pdf", "pdf")).toBe("licence.pdf");
    expect(cleanFileName("../../etc/passwd", "pdf")).toBe("passwd");
    expect(cleanFileName('my "licence"\r\n<1>.pdf', "pdf")).toBe("my licence1.pdf");
    expect(cleanFileName(".hidden", "pdf")).toBe("hidden");
  });

  it("falls back to a plain name", () => {
    expect(cleanFileName(undefined, "png")).toBe("document.png");
    expect(cleanFileName("///", "jpg")).toBe("document.jpg");
  });

  it("keeps the end of very long names, where the extension is", () => {
    const name = cleanFileName(`${"a".repeat(300)}.pdf`, "pdf");
    expect(name).toHaveLength(120);
    expect(name.endsWith(".pdf")).toBe(true);
  });
});

describe("contentDisposition", () => {
  it("opens images and downloads PDFs", () => {
    expect(contentDisposition("id.png", "image/png")).toMatch(/^inline;/);
    expect(contentDisposition("licence.pdf", "application/pdf")).toMatch(/^attachment;/);
  });

  it("encodes names that are not plain ASCII", () => {
    expect(contentDisposition("Akwaaba é.pdf", "application/pdf")).toBe(
      `attachment; filename="Akwaaba _.pdf"; filename*=UTF-8''Akwaaba%20%C3%A9.pdf`,
    );
  });
});

describe("MemoryFileStore", () => {
  it("stores, reads and deletes", async () => {
    const store = new MemoryFileStore();
    await store.put("a/b", Buffer.from("hi"), "text/plain");
    expect((await store.get("a/b"))?.contentType).toBe("text/plain");
    await store.delete("a/b");
    expect(await store.get("a/b")).toBeNull();
  });
});
