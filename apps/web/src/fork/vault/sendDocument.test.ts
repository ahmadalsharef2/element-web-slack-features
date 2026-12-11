/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";

import ContentMessages from "../../ContentMessages";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { RoomUpload } from "../../models/RoomUpload";
import { sendDocument } from "./sendDocument";

const file = new File(["12345"], "bescheid.pdf", { type: "application/pdf" });

describe("sendDocument", () => {
    let sendContentToRoom: ReturnType<typeof vi.fn>;
    const client = (limit?: number): MatrixClient =>
        ({
            getMediaConfig: vi.fn().mockResolvedValue(limit === undefined ? {} : { "m.upload.size": limit }),
        }) as unknown as MatrixClient;

    beforeEach(() => {
        sendContentToRoom = vi.fn().mockResolvedValue(undefined);
        vi.spyOn(ContentMessages, "sharedInstance").mockReturnValue({ sendContentToRoom } as any);
    });

    afterEach(() => vi.restoreAllMocks());

    it("sends the file with its text", async () => {
        const c = client(1000);
        await sendDocument(c, "!tax", file, "Steuer");
        expect(sendContentToRoom).toHaveBeenCalledWith(
            file,
            "!tax",
            undefined,
            c,
            undefined,
            undefined,
            undefined,
            undefined,
            "Steuer",
        );
    });

    it("refuses a file over the server's limit without uploading it", async () => {
        await expect(sendDocument(client(4), "!tax", file, undefined)).rejects.toThrow(
            "bescheid.pdf is larger than the server allows (0 MB)",
        );
        expect(sendContentToRoom).not.toHaveBeenCalled();
    });

    it("sends when the server names no limit or cannot be asked", async () => {
        await sendDocument(client(), "!tax", file, undefined);
        const failing = { getMediaConfig: vi.fn().mockRejectedValue(new Error("no")) } as unknown as MatrixClient;
        await sendDocument(failing, "!tax", file, undefined);
        expect(sendContentToRoom).toHaveBeenCalledTimes(2);
    });

    it("fails when the upload reports a failure for this file and room", async () => {
        sendContentToRoom.mockImplementation(async () => {
            const upload = new RoomUpload("!tax", "bescheid.pdf");
            defaultDispatcher.dispatch({ action: Action.UploadFailed, upload, error: new Error("413") });
        });
        await expect(sendDocument(client(), "!tax", file, undefined)).rejects.toThrow("bescheid.pdf was not sent");
    });

    it("is not failed by another upload's failure", async () => {
        sendContentToRoom.mockImplementation(async () => {
            const upload = new RoomUpload("!other", "bescheid.pdf");
            defaultDispatcher.dispatch({ action: Action.UploadFailed, upload, error: new Error("413") });
        });
        await expect(sendDocument(client(), "!tax", file, undefined)).resolves.toBeUndefined();
    });
});
