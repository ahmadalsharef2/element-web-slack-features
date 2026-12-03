/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/** A file imported with `?inline`: the bundler hands it over as a data: URL. */
declare module "*?inline" {
    const dataUrl: string;
    export default dataUrl;
}
