/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/src/logger";

import { isReadableImage, readImageTexts } from "../documents/readImageText";
import { decodeText } from "../documents/documentToHtml";
import { MAX_DOCUMENT_TEXT_LENGTH } from "../documents/documentText";

/** Text files read as they are, by extension, for when the browser gives no type. */
const TEXT_EXTENSIONS = new Set(["txt", "md", "markdown", "csv", "tsv", "json", "xml", "log"]);
const HTML_EXTENSIONS = new Set(["html", "htm"]);
const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
/** A PDF longer than this is read only this far; its first pages are what a letter is found by. */
const MAX_PDF_PAGES = 50;

function extension(file: File): string {
    return file.name.split(".").pop()?.toLowerCase() ?? "";
}

/** Whether the file is a PDF. */
export function isPdf(file: File): boolean {
    return file.type === "application/pdf" || extension(file) === "pdf";
}

/** The text layer of a PDF, page by page. A scanned PDF has none and gives an empty text. */
async function readPdfText(file: File): Promise<string> {
    const pdfjs = await import("pdfjs-dist");
    // pdf.js runs in the page: the content security policy has no room for the worker it would start
    const scope = globalThis as { pdfjsWorker?: unknown };
    scope.pdfjsWorker ??= await import("pdfjs-dist/build/pdf.worker.min.mjs");

    const loading = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    try {
        const doc = await loading.promise;
        const pages: string[] = [];
        let length = 0;
        for (let n = 1; n <= Math.min(doc.numPages, MAX_PDF_PAGES) && length < MAX_DOCUMENT_TEXT_LENGTH; n++) {
            const content = await (await doc.getPage(n)).getTextContent();
            const text = content.items
                .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : ""))
                .join("")
                .trim();
            pages.push(text);
            length += text.length;
        }
        return pages.filter(Boolean).join("\n\n");
    } finally {
        await loading.destroy();
    }
}

/** The text of a Word file, without its formatting. */
async function readDocxText(file: File): Promise<string> {
    const mammoth = (await import("mammoth/mammoth.browser.min.js")).default;
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return result.value;
}

/**
 * Reads the text of a document of any kind, on this device: pictures with text recognition, PDFs by their text
 * layer, Word files, web pages and text files. Returns undefined for a file with no text or of another kind, and
 * when reading fails: a document without text is still kept.
 */
export async function readDocumentText(file: File, signal?: AbortSignal): Promise<string | undefined> {
    try {
        let text: string | undefined;
        if (isReadableImage(file)) {
            [text] = await readImageTexts([file], undefined, signal);
        } else if (isPdf(file)) {
            text = await readPdfText(file);
        } else if (file.type === DOCX_TYPE || extension(file) === "docx") {
            text = await readDocxText(file);
        } else if (file.type === "text/html" || HTML_EXTENSIONS.has(extension(file))) {
            const doc = new DOMParser().parseFromString(decodeText(await file.arrayBuffer()), "text/html");
            text = doc.body.textContent ?? undefined;
        } else if (file.type.startsWith("text/") || TEXT_EXTENSIONS.has(extension(file))) {
            text = decodeText(await file.arrayBuffer());
        }
        return text?.trim() || undefined;
    } catch (e) {
        logger.warn(`Could not read the text of ${file.name}`, e);
        return undefined;
    }
}

/** Reads the text of the pages of a scan, in order, as one text. */
export async function readPagesText(
    pages: File[],
    onProgress?: (done: number, total: number) => void,
    signal?: AbortSignal,
): Promise<string | undefined> {
    const texts = await readImageTexts(pages, onProgress, signal);
    return texts.filter(Boolean).join("\n\n") || undefined;
}
