/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// Scratch: odd files, a slow network and the known issues, recorded rather than asserted. Deleted after the check.

import { type Page } from "@playwright/test";
import { rejectToastIfExists } from "@element-hq/element-web-playwright-common";

import { test, expect } from "../../element-web-test";

const ODD = "/tmp/claude-1000/s/468082595401/scratchpad/odd";
const SHOTS = "/tmp/claude-1000/s/468082595401/scratchpad";
const log = (label: string, value: unknown): void => console.log(`RESULT ${label}: ${JSON.stringify(value)}`);

async function dismissToasts(page: Page): Promise<void> {
    for (let round = 0; round < 3; round++) {
        await rejectToastIfExists(page, "Verify this device", { timeout: 300 });
        if (await rejectToastIfExists(page, "Turn on key storage", { timeout: 300 })) {
            await page.getByRole("button", { name: "Yes, dismiss" }).click();
        }
        await rejectToastIfExists(page, "Notifications", { timeout: 300 });
    }
}

/** Opens the vault tab, creates the vault and the given rooms in it (encrypted unless named in `plain`). */
async function openVault(page: Page, rooms: string[], plain: string[] = []): Promise<void> {
    await page.getByRole("button", { name: "Document Vault" }).first().click();
    await page.getByRole("button", { name: "Create the vault" }).waitFor();
    await dismissToasts(page);
    await page.getByRole("button", { name: "Create the vault" }).click({ timeout: 20_000 });
    await page.getByRole("button", { name: /^Scan/ }).waitFor({ timeout: 30_000 });
    log("step", "vault created");
    await page.evaluate(
        async ({ rooms, plain }) => {
            const client = window.mxMatrixClientPeg.get()!;
            let space = client.getRooms().find((r) => r.isSpaceRoom() && r.name === "Document Vault");
            for (let i = 0; !space && i < 50; i++) {
                await new Promise((r) => setTimeout(r, 200));
                space = client.getRooms().find((r) => r.isSpaceRoom() && r.name === "Document Vault");
            }
            for (const name of rooms) {
                const initial_state: any[] = [
                    { type: "m.space.parent", state_key: space!.roomId, content: { via: ["localhost"] } },
                ];
                if (!plain.includes(name)) {
                    initial_state.push({
                        type: "m.room.encryption",
                        state_key: "",
                        content: { algorithm: "m.megolm.v1.aes-sha2" },
                    });
                }
                const { room_id } = await client.createRoom({ name, preset: "private_chat" as any, initial_state });
                await client.sendStateEvent(space!.roomId, "m.space.child" as any, { via: ["localhost"] }, room_id);
            }
        },
        { rooms, plain },
    );
    log("step", "rooms created");
    for (const name of rooms) await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
    log("step", "rooms visible");
}

async function upload(page: Page, files: string[]): Promise<number> {
    const started = Date.now();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: /^Upload/ }).click();
    await (await chooser).setFiles(files);
    log("step", "files picked");
    await page.getByRole("button", { name: "Send" }).waitFor({ timeout: 120_000 }).catch(async (e) => {
        await page.screenshot({ path: `${SHOTS}/odd-stuck.png` });
        log("busy text", await page.locator(".mx_DocumentVault_busy").textContent().catch(() => null));
        throw e;
    });
    return Date.now() - started;
}

async function drafts(page: Page): Promise<Array<{ file?: string; text?: string; goesTo?: string }>> {
    return page.locator(".mx_DocumentVault_draft").evaluateAll((items) =>
        items.map((li) => ({
            file: li.querySelector(".mx_DocumentVault_draftName")?.textContent ?? undefined,
            text: li.querySelector(".mx_DocumentVault_draftText")?.textContent ?? undefined,
            goesTo: li.querySelector("select")?.selectedOptions[0]?.textContent ?? undefined,
        })),
    );
}

/** What this user sent to a room: file name, kind, whether encrypted, and its text. */
async function sentTo(page: Page, roomName: string): Promise<any[]> {
    return page.evaluate((roomName) => {
        const client = window.mxMatrixClientPeg.get()!;
        const room = client.getRooms().find((r) => r.name === roomName)!;
        return room
            .getLiveTimeline()
            .getEvents()
            .filter((e) => e.getSender() === client.getSafeUserId() && e.getContent().msgtype)
            .map((e) => ({
                file: e.getContent().body,
                msgtype: e.getContent().msgtype,
                encrypted: e.isEncrypted(),
                size: e.getContent().info?.size,
                text: e.getContent()["com.ahmadalsharef.libermsg.text"],
            }));
    }, roomName);
}

/** The vault's notice under the page, if any, after waiting for one. */
async function notice(page: Page, timeout = 60_000): Promise<string> {
    const status = page.locator(".mx_DocumentVault_notice");
    await status.waitFor({ timeout }).catch(() => {});
    return (await status.textContent().catch(() => "")) ?? "";
}

test.describe("Document Vault, odd cases", () => {
    test.use({ displayName: "Janet" });
    test.setTimeout(600_000);

    test("long PDF, locked PDF, HEIC", async ({ page, user: _user }) => {
        await openVault(page, ["Steuer", "Rundfunkbeitrag", "Sonstiges"]);

        const ms = await upload(page, [`${ODD}/lang-60-seiten.pdf`, `${ODD}/gesperrt.pdf`, `${ODD}/iphone-foto.heic`]);
        log("read 3 files ms", ms);
        log("drafts", await drafts(page));
        await page.screenshot({ path: `${SHOTS}/odd-01-drafts.png`, fullPage: true });
        for (const select of await page.getByRole("combobox").all()) {
            if ((await select.locator("option:checked").textContent()) === "Choose a category") {
                await select.selectOption({ label: "Sonstiges" });
            }
        }
        await page.getByRole("button", { name: "Send" }).click();
        log("notice", await notice(page));
        await page.waitForTimeout(3000);
        const errorDialog = await page.getByRole("dialog").textContent().catch(() => null);
        log("error dialog", errorDialog);
        const steuer = await sentTo(page, "Steuer");
        log(
            "long pdf",
            steuer.map((e) => ({
                ...e,
                text: undefined,
                textLength: e.text?.length,
                hasPage50: e.text?.includes("Seite 50 "),
                hasPage51: e.text?.includes("Seite 51 "),
                hasPage55Word: e.text?.includes("Zauberwort"),
            })),
        );
        log("sonstiges", await sentTo(page, "Sonstiges"));

        // A HEIC photo as a page of a scan
        const chooser = page.waitForEvent("filechooser");
        await page.getByRole("button", { name: /^Scan/ }).click();
        await (await chooser).setFiles(`${ODD}/iphone-foto.heic`);
        await page.getByRole("button", { name: "Done" }).click();
        log("heic scan notice", await notice(page, 30_000));
        await page.screenshot({ path: `${SHOTS}/odd-02-heic-scan.png` });
    });

    test("48-megapixel photo on a phone-speed CPU", async ({ page, user: _user }) => {
        await openVault(page, ["Rundfunkbeitrag"]);
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });

        const ms = await upload(page, [`${ODD}/riesenfoto-48mp.jpg`]);
        log("upload big photo ms (4x slower CPU)", ms);
        log("drafts", await drafts(page));
        await page.getByRole("button", { name: "Send" }).click();
        log("notice", await notice(page));

        const started = Date.now();
        const chooser = page.waitForEvent("filechooser");
        await page.getByRole("button", { name: /^Scan/ }).click();
        await (await chooser).setFiles(`${ODD}/riesenfoto-48mp.jpg`);
        await page.getByRole("button", { name: "Done" }).click();
        await page.getByRole("button", { name: "Send" }).waitFor({ timeout: 300_000 });
        log("scan big photo ms (4x slower CPU)", Date.now() - started);
        log("drafts", await drafts(page));
        await page.getByRole("button", { name: "Send" }).click();
        log("notice", await notice(page));
        await page.waitForTimeout(3000);
        log(
            "sent",
            (await sentTo(page, "Rundfunkbeitrag")).map((e) => ({ ...e, text: e.text?.slice(0, 60) })),
        );
        const memory = await page.evaluate(() => (performance as any).memory?.usedJSHeapSize);
        log("JS heap MB after", Math.round((memory ?? 0) / 1e6));
    });

    test("file over the upload limit", async ({ page, user: _user }) => {
        await openVault(page, ["Sonstiges"]);
        await upload(page, [`${ODD}/zu-gross-60mb.zip`]);
        await page.getByRole("combobox").selectOption({ label: "Sonstiges" });
        await page.getByRole("button", { name: "Send" }).click();
        log("notice", await notice(page, 120_000));
        await page.waitForTimeout(3000);
        log("dialog", await page.getByRole("dialog").textContent().catch(() => null));
        log("drafts left", await drafts(page));
        log("sent", await sentTo(page, "Sonstiges"));
        await page.screenshot({ path: `${SHOTS}/odd-03-too-big.png` });
    });

    test("slow network, a new category, and a room that is not encrypted", async ({ page, user: _user }) => {
        await openVault(page, ["Steuer", "Unverschluesselt"], ["Unverschluesselt"]);
        const cdp = await page.context().newCDPSession(page);
        // A slow phone connection: 600 ms each way, about 400 kbit/s
        await cdp.send("Network.enable");
        await cdp.send("Network.emulateNetworkConditions", {
            offline: false,
            latency: 600,
            downloadThroughput: 50_000,
            uploadThroughput: 50_000,
        });
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });

        await upload(page, ["/tmp/claude-1000/s/468082595401/scratchpad/mock/krankenkasse.png"]);
        log("drafts", await drafts(page));
        await page.getByRole("combobox").selectOption({ label: "New category…" });
        await page.getByRole("textbox").fill("Krankenkasse");
        let started = Date.now();
        await page.getByRole("button", { name: "Send" }).click();
        log("new room on slow network: notice", await notice(page, 180_000));
        log("new room on slow network ms", Date.now() - started);
        log("sent", (await sentTo(page, "Krankenkasse")).map((e) => ({ ...e, text: e.text?.slice(0, 40) })));

        // A room of the vault without encryption: nothing may be sent to it
        await upload(page, ["/tmp/claude-1000/s/468082595401/scratchpad/mock/krankenkasse.png"]);
        await page.getByRole("combobox").selectOption({ label: "Unverschluesselt" });
        started = Date.now();
        await page.getByRole("button", { name: "Send" }).click();
        log("unencrypted room: notice", await notice(page, 60_000));
        log("unencrypted room ms", Date.now() - started);
        log("drafts left", await drafts(page));
        log("sent to unencrypted room", await sentTo(page, "Unverschluesselt"));
        await page.screenshot({ path: `${SHOTS}/odd-04-unencrypted.png` });
    });

    test("known issue: an empty room added while the tab is open", async ({ page, user: _user }) => {
        await openVault(page, ["Steuer"]);
        await page.getByRole("button", { name: "Steuer", exact: true }).click();
        await dismissToasts(page);
        const list = page.getByTestId("room-list");
        await list.waitFor();
        log("list before", await list.innerText());
        await page.evaluate(async () => {
            const client = window.mxMatrixClientPeg.get()!;
            const space = client.getRooms().find((r) => r.isSpaceRoom() && r.name === "Document Vault")!;
            const { room_id } = await client.createRoom({
                name: "Neu",
                preset: "private_chat" as any,
                initial_state: [{ type: "m.space.parent", state_key: space.roomId, content: { via: ["localhost"] } }],
            });
            await client.sendStateEvent(space.roomId, "m.space.child" as any, { via: ["localhost"] }, room_id);
        });
        await page.waitForTimeout(5000);
        log("list after adding Neu", await list.innerText());
        log("space bar items named Document Vault", await page.getByRole("button", { name: "Document Vault" }).count());
        await page.screenshot({ path: `${SHOTS}/odd-05-known-issue.png` });
    });
});
