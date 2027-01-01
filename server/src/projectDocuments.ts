import crypto from 'node:crypto';
import { supabaseAdmin } from './auth.js';

// Files for a project (drawings, permits, agreements) in a private bucket. project_attachments.storage_path holds the
// path of the file, or the web address of a document that was added as a link.

export const DOCUMENT_BUCKET = 'project-documents';
const LINK_SECONDS = 60 * 60;
const MAX_BYTES = 7 * 1024 * 1024; // a request is at most 10 MB, and base64 makes a file a third larger

const isPdf = (file: Buffer) => file.subarray(0, 5).toString('latin1') === '%PDF-';
const isJpeg = (file: Buffer) => file[0] === 0xff && file[1] === 0xd8 && file[2] === 0xff;
const isPng = (file: Buffer) => file.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
const isZip = (file: Buffer) => file[0] === 0x50 && file[1] === 0x4b && file[2] === 0x03 && file[3] === 0x04;
/** The only files that are kept. The type comes from here and from the file itself, never from what the browser says. */
const KINDS: Record<string, { mime: string; matches: (file: Buffer) => boolean }> = {
    pdf: { mime: 'application/pdf', matches: isPdf },
    jpg: { mime: 'image/jpeg', matches: isJpeg },
    jpeg: { mime: 'image/jpeg', matches: isJpeg },
    png: { mime: 'image/png', matches: isPng },
    docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', matches: isZip },
    xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', matches: isZip },
};
const refuse = (message: string) => Object.assign(new Error(message), { statusCode: 400 });

export function readDocument(name: unknown, content: unknown) {
    const filename = String(name ?? '').replace(/[\u0000-\u001f/\\]/g, ' ').trim().slice(-150);
    const kind = KINDS[filename.split('.').pop()?.toLowerCase() ?? ''];
    if (!kind) throw refuse('Choose a PDF, photo, Word or Excel file.');
    const file = typeof content === 'string' ? Buffer.from(content, 'base64') : Buffer.alloc(0);
    if (file.length === 0) throw refuse('This file is empty.');
    if (file.length > MAX_BYTES) throw refuse('This file is too large. The limit is 7 MB.');
    if (!kind.matches(file)) throw refuse('This file could not be read. Save it again and retry.');
    return { filename, file, mime: kind.mime };
}

let bucketReady: Promise<void> | undefined;
function readyBucket() {
    bucketReady ??= (async () => {
        const { error } = await supabaseAdmin.storage.createBucket(DOCUMENT_BUCKET, { public: false, fileSizeLimit: MAX_BYTES });
        if (error && !/already exists/i.test(error.message)) throw error;
    })().catch((error) => {
        bucketReady = undefined; // try again with the next request
        throw error;
    });
    return bucketReady;
}

export async function storeDocument(companyId: string, projectId: string, name: unknown, content: unknown) {
    const { filename, file, mime } = readDocument(name, content);
    await readyBucket();
    const path = `${companyId}/${projectId}/${crypto.randomUUID()}`;
    const { error } = await supabaseAdmin.storage.from(DOCUMENT_BUCKET).upload(path, file, { contentType: mime });
    if (error) throw error;
    return { path, filename, mime, size: file.length };
}

const isLink = (path: string) => /^https?:\/\//i.test(path);

export async function removeDocument(path: string) {
    if (isLink(path)) return;
    const { error } = await supabaseAdmin.storage.from(DOCUMENT_BUCKET).remove([path]);
    if (error) throw error;
}

/** The address to open each document: the link itself, or a link to the stored file that works for one hour. */
export async function documentUrls(rows: Array<{ id: string; storage_path: string }>): Promise<Map<string, string>> {
    const urls = new Map(rows.filter((row) => isLink(row.storage_path)).map((row) => [row.id, row.storage_path]));
    const stored = rows.filter((row) => !isLink(row.storage_path));
    if (stored.length === 0) return urls;
    const { data, error } = await supabaseAdmin.storage.from(DOCUMENT_BUCKET).createSignedUrls(stored.map((row) => row.storage_path), LINK_SECONDS);
    if (error) throw error;
    for (const link of data ?? []) {
        const row = stored.find((one) => one.storage_path === link.path);
        if (!link.error && row && link.signedUrl) urls.set(row.id, link.signedUrl);
    }
    return urls;
}
