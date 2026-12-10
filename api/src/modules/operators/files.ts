/** Largest document accepted, in bytes. */
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

export type DocumentType = { contentType: string; extension: string };

const SIGNATURES: { bytes: number[]; type: DocumentType }[] = [
  // "%PDF-"
  {
    bytes: [0x25, 0x50, 0x44, 0x46, 0x2d],
    type: { contentType: "application/pdf", extension: "pdf" },
  },
  {
    bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    type: { contentType: "image/png", extension: "png" },
  },
  { bytes: [0xff, 0xd8, 0xff], type: { contentType: "image/jpeg", extension: "jpg" } },
];

/**
 * The file's real type, read from its first bytes. The name and the type the browser sent
 * are ignored: both are chosen by the uploader. Null for anything but PDF, PNG and JPEG.
 */
export function detectDocumentType(data: Buffer): DocumentType | null {
  for (const { bytes, type } of SIGNATURES) {
    if (data.length >= bytes.length && bytes.every((byte, i) => data[i] === byte)) return type;
  }
  return null;
}

/**
 * The uploader's file name, made safe to store and show: no folders, no control characters,
 * no quotes, at most 120 characters. Only ever used for display.
 */
export function cleanFileName(name: string | undefined, fallbackExtension: string): string {
  const base = (name ?? "").split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .normalize("NFC")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f"<>|*?:]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "");
  if (!cleaned) return `document.${fallbackExtension}`;
  return cleaned.length > 120 ? cleaned.slice(cleaned.length - 120) : cleaned;
}

/**
 * Content-Disposition for a download. Images open in the browser; PDFs download, because a
 * PDF viewer can run scripts inside the file.
 */
export function contentDisposition(fileName: string, contentType: string): string {
  const mode = contentType.startsWith("image/") ? "inline" : "attachment";
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${mode}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
