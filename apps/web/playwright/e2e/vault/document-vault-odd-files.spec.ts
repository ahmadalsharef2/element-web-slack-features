/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { writeFile } from "node:fs/promises";
import { type Page } from "@playwright/test";
import { rejectToastIfExists } from "@element-hq/element-web-playwright-common";

import { test, expect } from "../../element-web-test";
import { getSampleFilePath } from "../../sample-files";

const sample = (name: string): string => getSampleFilePath(`vault/${name}`);

/** Closes the toasts a new account gets, which cover the page; they can appear late, so it looks a few times. */
async function dismissToasts(page: Page): Promise<void> {
    for (let round = 0; round < 3; round++) {
        await rejectToastIfExists(page, "Verify this device", { timeout: 300 });
        if (await rejectToastIfExists(page, "Turn on key storage", { timeout: 300 })) {
            await page.getByRole("button", { name: "Yes, dismiss" }).click();
        }
        await rejectToastIfExists(page, "Notifications", { timeout: 300 });
    }
}

/** Creates the vault and these rooms in it, encrypted unless named in `plain`, as a person could in the space. */
async function openVault(page: Page, rooms: string[], plain: string[] = []): Promise<void> {
    await page.getByRole("button", { name: "Document Vault" }).first().click();
    await page.getByRole("button", { name: "Create the vault" }).waitFor();
    await dismissToasts(page);
    await page.getByRole("button", { name: "Create the vault" }).click();
    await page.getByRole("button", { name: /^Scan/ }).waitFor();
    await page.evaluate(
        async ({ rooms, plain }) => {
            const client = window.mxMatrixClientPeg.get()!;
            const findSpace = (): ReturnType<typeof client.getRoom> | undefined =>
                client.getRooms().find((r) => r.isSpaceRoom() && r.name === "Document Vault");
            for (let i = 0; !findSpace() && i < 50; i++) await new Promise((r) => setTimeout(r, 200));
            const space = findSpace()!;
            for (const name of rooms) {
                const initialState: any[] = [
                    { type: "m.space.parent", state_key: space.roomId, content: { via: ["localhost"] } },
                ];
                if (!plain.includes(name)) {
                    initialState.push({
                        type: "m.room.encryption",
                        state_key: "",
                        content: { algorithm: "m.megolm.v1.aes-sha2" },
                    });
                }
                const { room_id: roomId } = await client.createRoom({
                    name,
                    preset: "private_chat" as any,
                    initial_state: initialState,
                });
                await client.sendStateEvent(space.roomId, "m.space.child" as any, { via: ["localhost"] }, roomId);
            }
        },
        { rooms, plain },
    );
    for (const name of rooms) await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
}

async function upload(page: Page, files: string[]): Promise<void> {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: /^Upload/ }).click();
    await (await chooser).setFiles(files);
    await page.getByRole("button", { name: "Send" }).waitFor({ timeout: 60_000 });
}

/** What this user sent to a room: file name, whether encrypted, and its text. */
async function sentTo(
    page: Page,
    roomName: string,
): Promise<Array<{ file: string; encrypted: boolean; text?: string }>> {
    return page.evaluate((roomName) => {
        const client = window.mxMatrixClientPeg.get()!;
        const room = client.getRooms().find((r) => r.name === roomName)!;
        return room
            .getLiveTimeline()
            .getEvents()
            .filter((e) => e.getSender() === client.getSafeUserId() && e.getContent().msgtype)
            .map((e) => ({
                file: e.getContent().body,
                encrypted: e.isEncrypted(),
                text: e.getContent()["com.ahmadalsharef.libermsg.text"],
            }));
    }, roomName);
}

test.describe("Document Vault with odd files", () => {
    test.use({ displayName: "Janet" });

    test("reads a long PDF's first 50 pages, and keeps a locked PDF and a HEIC photo without text", async ({
        page,
        user: _user,
    }) => {
        test.slow();
        await openVault(page, ["Steuer", "Sonstiges"]);
        await upload(page, [sample("lang-60-seiten.pdf"), sample("gesperrt.pdf"), sample("iphone-foto.heic")]);

        const long = page.locator(".mx_DocumentVault_draft").filter({ hasText: "lang-60-seiten.pdf" });
        await expect(long.getByText(/^Seite 1 Steuer Bescheid/)).toBeVisible();
        await expect(long.getByRole("combobox").locator("option:checked")).toHaveText("Steuer");
        for (const name of ["gesperrt.pdf", "iphone-foto.heic"]) {
            const draft = page.locator(".mx_DocumentVault_draft").filter({ hasText: name });
            await expect(draft.getByText("No text found")).toBeVisible();
            await draft.getByRole("combobox").selectOption({ label: "Sonstiges" });
        }
        await page.getByRole("button", { name: "Send" }).click();
        await expect(page.getByText("Sent to Steuer, Sonstiges")).toBeVisible({ timeout: 30_000 });

        const [pdf] = await sentTo(page, "Steuer");
        expect(pdf.encrypted).toBe(true);
        expect(pdf.text).toContain("Seite 50 Steuer");
        // Page 51 on is not read, so the word only on page 55 is not there
        expect(pdf.text).not.toContain("Seite 51 ");
        expect(pdf.text).not.toContain("Zauberwort");
        const others = await sentTo(page, "Sonstiges");
        expect(others.map((e) => [e.file, e.encrypted, e.text])).toEqual([
            ["gesperrt.pdf", true, undefined],
            ["iphone-foto.heic", true, undefined],
        ]);

        // The browser cannot draw a HEIC photo, so it cannot be a page of a scan
        const chooser = page.waitForEvent("filechooser");
        await page.getByRole("button", { name: /^Scan/ }).click();
        await (await chooser).setFiles(sample("iphone-foto.heic"));
        await page.getByRole("button", { name: "Done" }).click();
        await expect(page.getByText("Could not make a PDF of the scan")).toBeVisible();
    });

    test("keeps a file over the upload limit instead of claiming it was sent", async ({
        page,
        user: _user,
    }, testInfo) => {
        test.slow();
        // The test homeserver allows 50 MB
        const big = testInfo.outputPath("zu-gross-60mb.zip");
        await writeFile(big, Buffer.alloc(60 * 1024 * 1024, 1));
        await openVault(page, ["Sonstiges"]);
        await upload(page, [big]);
        await page.getByRole("combobox").selectOption({ label: "Sonstiges" });
        await page.getByRole("button", { name: "Send" }).click();

        await expect(
            page.getByText("Could not send: zu-gross-60mb.zip is larger than the server allows (50 MB)"),
        ).toBeVisible();
        await expect(page.getByText("zu-gross-60mb.zip", { exact: true })).toBeVisible();
        expect(await sentTo(page, "Sonstiges")).toEqual([]);
    });

    test("sends nothing to a room of the vault that is not encrypted", async ({ page, user: _user }) => {
        test.slow();
        await openVault(page, ["Offen"], ["Offen"]);
        await upload(page, [sample("krankenkasse.png")]);
        await page.getByRole("combobox").selectOption({ label: "Offen" });
        await page.getByRole("button", { name: "Send" }).click();

        await expect(page.getByText(/^Could not send: Room .* is not encrypted$/)).toBeVisible({ timeout: 30_000 });
        await expect(page.getByText("krankenkasse.png", { exact: true })).toBeVisible();
        expect(await sentTo(page, "Offen")).toEqual([]);
    });
});
