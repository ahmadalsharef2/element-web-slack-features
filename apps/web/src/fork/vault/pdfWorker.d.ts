/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// pdf.js's worker, loaded into the page itself: pdf.js then runs without a separate worker.
declare module "pdfjs-dist/build/pdf.worker.min.mjs" {
    export const WorkerMessageHandler: unknown;
}
