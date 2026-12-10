/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Page } from "@playwright/test";
import { rejectToastIfExists } from "@element-hq/element-web-playwright-common";

import { test, expect } from "../../element-web-test";
import { getSampleFilePath } from "../../sample-files";

const letter = (name: string, text: string): { name: string; mimeType: string; buffer: Buffer } => ({
    name,
    mimeType: "text/plain",
    buffer: Buffer.from(text),
});

/** Closes the toasts a new account gets, which cover the page; they can appear late, so it looks a few times. */
async function dismissToasts(page: Page): Promise<void> {
    for (let round = 0; round < 5; round++) {
        await rejectToastIfExists(page, "Verify this device", { timeout: 500 });
        if (await rejectToastIfExists(page, "Turn on key storage", { timeout: 500 })) {
            await page.getByRole("button", { name: "Yes, dismiss" }).click();
        }
        await rejectToastIfExists(page, "Notifications", { timeout: 500 });
    }
}

test.describe("Document Vault", () => {
    test.use({ displayName: "Janet" });

    test("creates the vault, sends documents to new and suggested rooms, and scans pages into a PDF", async ({
        page,
        // Signs in first
        user: _user,
    }) => {
        test.slow();
        // The tab comes first in the space bar; the vault's own space, once made, has the same name
        await page.getByRole("button", { name: "Document Vault" }).first().click();
        await page.getByRole("button", { name: "Create the vault" }).waitFor();
        await dismissToasts(page);
        await page.getByRole("button", { name: "Create the vault" }).click();
        await expect(page.getByText("No categories yet. Sending the first document creates one.")).toBeVisible();

        // Two files, each into a new room named by the person
        let chooser = page.waitForEvent("filechooser");
        await page.getByRole("button", { name: /^Upload/ }).click();
        await (
            await chooser
        ).setFiles([
            letter("bescheid.txt", "Finanzamt Mainz\nSteuerbescheid für 2025"),
            letter("vermieter.txt", "Mieterhöhung zum 1. Januar"),
        ]);
        await expect(page.getByText("Steuerbescheid für 2025")).toBeVisible();
        const names = page.getByRole("textbox", { name: "Name of the new category" });
        await names.nth(0).fill("Steuer");
        await names.nth(1).fill("Miete");
        await page.getByRole("button", { name: "Send" }).click();
        await expect(page.getByText("Sent to Steuer, Miete")).toBeVisible({ timeout: 30_000 });
        await expect(page.getByRole("button", { name: "Steuer", exact: true })).toBeVisible();
        await expect(page.getByRole("button", { name: "Miete", exact: true })).toBeVisible();

        // The next tax letter is sent to Steuer without choosing
        chooser = page.waitForEvent("filechooser");
        await page.getByRole("button", { name: /^Upload/ }).click();
        await (await chooser).setFiles(letter("nachzahlung.txt", "Steuer: Nachzahlung"));
        const goesTo = page.getByRole("combobox", { name: "Goes to" });
        await expect(goesTo.locator("option:checked")).toHaveText("Steuer");
        await page.getByRole("button", { name: "Send" }).click();
        await expect(page.getByText("Sent to Steuer")).toBeVisible({ timeout: 30_000 });

        // A scan of two pages becomes one PDF
        chooser = page.waitForEvent("filechooser");
        await page.getByRole("button", { name: /^Scan/ }).click();
        await (await chooser).setFiles(getSampleFilePath("element.png"));
        chooser = page.waitForEvent("filechooser");
        await page.getByRole("button", { name: "Take another page" }).click();
        await (await chooser).setFiles(getSampleFilePath("riot.png"));
        await expect(page.getByRole("img", { name: /^Page \d$/ })).toHaveCount(2);
        await page.getByRole("button", { name: "Done" }).click();
        await expect(page.getByText(/^Scan \d{4}-\d\d-\d\d \d\d\.\d\d\.pdf$/)).toBeVisible({ timeout: 60_000 });
        await page.getByRole("combobox", { name: "Goes to" }).selectOption({ label: "Miete" });
        await page.getByRole("button", { name: "Send" }).click();
        await expect(page.getByText("Sent to Miete")).toBeVisible({ timeout: 30_000 });

        // The rooms are encrypted and hold the documents
        await page.getByRole("button", { name: "Steuer", exact: true }).click();
        await expect(page.getByText("bescheid.txt")).toBeVisible();
        await expect(page.getByText("nachzahlung.txt")).toBeVisible();
        // Sent encrypted, with the text inside the event
        const sent = await page.evaluate(() => {
            const client = window.mxMatrixClientPeg.get()!;
            const room = client.getRooms().find((r) => r.name === "Steuer")!;
            return room
                .getLiveTimeline()
                .getEvents()
                .filter((e) => e.getContent().msgtype === "m.file")
                .map((e) => ({ encrypted: e.isEncrypted(), text: e.getContent()["com.ahmadalsharef.libermsg.text"] }));
        });
        expect(sent).toEqual([
            { encrypted: true, text: "Finanzamt Mainz\nSteuerbescheid für 2025" },
            { encrypted: true, text: "Steuer: Nachzahlung" },
        ]);
    });
});
