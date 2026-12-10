/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { fireEvent, render, screen, waitFor } from "test-utils-rtl";
import { type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import MatrixClientContext from "../../contexts/MatrixClientContext";
import ContentMessages from "../../ContentMessages";
import { ModuleApi } from "../../modules/Api";
import { MatrixClientPeg } from "../../MatrixClientPeg";
import { VAULT_TAB, VaultPage, registerDocumentVaultTab, scanFileName } from "./DocumentVaultTab";
import { readDocumentText, readPagesText } from "./readDocumentText";
import { jpegPagesToPdf, photoToJpegPage } from "./scanToPdf";
import { createVaultRoom, createVaultSpace, ensureEncrypted, findVaultSpace, vaultRooms } from "./vaultRooms";

vi.mock("./vaultRooms", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    findVaultSpace: vi.fn(),
    vaultRooms: vi.fn(),
    createVaultSpace: vi.fn(),
    createVaultRoom: vi.fn(),
    ensureEncrypted: vi.fn(),
}));
vi.mock("./readDocumentText", () => ({ readDocumentText: vi.fn(), readPagesText: vi.fn() }));
vi.mock("./scanToPdf", () => ({ photoToJpegPage: vi.fn(), jpegPagesToPdf: vi.fn() }));

const room = (roomId: string, name: string): Room => ({ roomId, name }) as Room;
const SPACE = room("!vault", "Document Vault");
const TAX = room("!tax", "Steuer");
const RENT = room("!rent", "Miete");

describe("<VaultPage />", () => {
    let client: MatrixClient;
    let send: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        client = { on: vi.fn(), off: vi.fn() } as unknown as MatrixClient;
        vi.mocked(findVaultSpace).mockReturnValue(SPACE);
        vi.mocked(vaultRooms).mockReturnValue([RENT, TAX]);
        vi.mocked(ensureEncrypted).mockResolvedValue(undefined);
        send = vi.fn().mockResolvedValue(undefined);
        vi.spyOn(ContentMessages, "sharedInstance").mockReturnValue({ sendContentToRoom: send } as any);
        vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:page", revokeObjectURL: vi.fn() }));
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.clearAllMocks();
    });

    const renderPage = (): ReturnType<typeof render> =>
        render(
            <MatrixClientContext.Provider value={client}>
                <VaultPage />
            </MatrixClientContext.Provider>,
        );

    const pick = (container: HTMLElement, input: "camera" | "gallery" | "upload", files: File[]): void => {
        const inputs = container.querySelectorAll<HTMLInputElement>("input[type=file]");
        const target = inputs[input === "camera" ? 0 : input === "gallery" ? 1 : 2];
        fireEvent.change(target, { target: { files } });
    };

    it("offers to create the vault when there is none", async () => {
        vi.mocked(findVaultSpace).mockReturnValue(undefined);
        renderPage();

        fireEvent.click(screen.getByRole("button", { name: "Create the vault" }));
        await waitFor(() => expect(createVaultSpace).toHaveBeenCalledWith(client));
    });

    it("lists the categories and opens one", () => {
        renderPage();
        expect(screen.getByRole("button", { name: "Miete" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Steuer" })).toBeInTheDocument();
    });

    it("reads uploaded files, suggests their rooms and sends each with its text", async () => {
        vi.mocked(readDocumentText).mockImplementation(async (file) =>
            file.name === "bescheid.pdf" ? "Ihr Steuerbescheid 2025" : "Mieterhöhung zum 1. Januar",
        );
        const { container } = renderPage();
        const tax = new File(["a"], "bescheid.pdf", { type: "application/pdf" });
        const rent = new File(["b"], "miete.docx");
        pick(container, "upload", [tax, rent]);

        await screen.findByText("Ihr Steuerbescheid 2025");
        const choices = screen.getAllByRole("combobox") as HTMLSelectElement[];
        expect(choices.map((select) => select.value)).toEqual(["!tax", "!rent"]);

        fireEvent.click(screen.getByRole("button", { name: "Send" }));
        await screen.findByText("Sent to Steuer, Miete");
        expect(send).toHaveBeenCalledWith(
            tax,
            "!tax",
            undefined,
            client,
            undefined,
            undefined,
            undefined,
            undefined,
            "Ihr Steuerbescheid 2025",
        );
        expect(send).toHaveBeenCalledWith(
            rent,
            "!rent",
            undefined,
            client,
            undefined,
            undefined,
            undefined,
            undefined,
            "Mieterhöhung zum 1. Januar",
        );
        expect(ensureEncrypted).toHaveBeenCalledWith(client, "!tax");
    });

    it("makes one new room for documents given the same new name", async () => {
        vi.mocked(readDocumentText).mockResolvedValue(undefined);
        vi.mocked(createVaultRoom).mockResolvedValue("!dentist");
        const { container } = renderPage();
        pick(container, "upload", [new File(["a"], "a.zip"), new File(["b"], "b.zip")]);

        await waitFor(() => expect(screen.getAllByText("No text found")).toHaveLength(2));
        const send_ = screen.getByRole("button", { name: "Send" });
        expect(send_).toHaveAttribute("aria-disabled", "true");

        for (const select of screen.getAllByRole("combobox")) {
            fireEvent.change(select, { target: { value: "new" } });
        }
        for (const input of screen.getAllByRole("textbox")) {
            fireEvent.change(input, { target: { value: "Zahnarzt" } });
        }
        fireEvent.click(send_);

        await screen.findByText("Sent to Zahnarzt");
        expect(createVaultRoom).toHaveBeenCalledTimes(1);
        expect(createVaultRoom).toHaveBeenCalledWith(client, SPACE, "Zahnarzt");
        expect(send).toHaveBeenCalledTimes(2);
    });

    it("keeps the documents not sent when sending fails", async () => {
        vi.mocked(readDocumentText).mockResolvedValue("Steuer");
        vi.mocked(ensureEncrypted).mockRejectedValue(new Error("Room !tax is not encrypted"));
        const { container } = renderPage();
        pick(container, "upload", [new File(["a"], "a.pdf")]);

        fireEvent.click(await screen.findByRole("button", { name: "Send" }));
        await screen.findByText("Could not send: Room !tax is not encrypted");
        expect(send).not.toHaveBeenCalled();
        expect(screen.getByText("a.pdf")).toBeInTheDocument();
    });

    it("scans several pages into one PDF with the text of all of them", async () => {
        const pdf = new Blob(["%PDF"], { type: "application/pdf" });
        vi.mocked(photoToJpegPage).mockResolvedValue({ jpeg: new Uint8Array(), width: 1, height: 1 });
        vi.mocked(jpegPagesToPdf).mockReturnValue(pdf);
        vi.mocked(readPagesText).mockResolvedValue("Rundfunkbeitrag Miete Miete");
        const { container } = renderPage();

        pick(container, "camera", [new File(["1"], "page1.jpg", { type: "image/jpeg" })]);
        await screen.findByRole("button", { name: "Remove page 1" });
        pick(container, "camera", [new File(["2"], "page2.jpg", { type: "image/jpeg" })]);
        pick(container, "gallery", [new File(["3"], "page3.jpg", { type: "image/jpeg" })]);
        fireEvent.click(screen.getByRole("button", { name: "Remove page 3" }));
        expect(screen.getAllByRole("img")).toHaveLength(2);

        fireEvent.click(screen.getByRole("button", { name: "Done" }));
        await screen.findByText("Rundfunkbeitrag Miete Miete");
        expect(readPagesText).toHaveBeenCalledWith([expect.any(File), expect.any(File)], expect.any(Function));
        expect(photoToJpegPage).toHaveBeenCalledTimes(2);
        expect(screen.getByText(/^Scan \d{4}-\d\d-\d\d \d\d\.\d\d\.pdf$/)).toBeInTheDocument();
        expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("!rent");
    });

    it("says so when a scan cannot be made into a PDF, and keeps the pages", async () => {
        vi.mocked(readPagesText).mockResolvedValue(undefined);
        vi.mocked(photoToJpegPage).mockRejectedValue(new Error("bad picture"));
        const { container } = renderPage();
        pick(container, "camera", [new File(["1"], "page1.heic", { type: "image/heic" })]);

        fireEvent.click(await screen.findByRole("button", { name: "Done" }));
        await screen.findByText("Could not make a PDF of the scan");
        expect(screen.getByRole("button", { name: "Remove page 1" })).toBeInTheDocument();
    });
});

describe("scanFileName", () => {
    it("names a scan by the date and time it was made", () => {
        expect(scanFileName(new Date(2026, 11, 10, 9, 5))).toBe("Scan 2026-12-10 09.05.pdf");
    });
});

describe("registerDocumentVaultTab", () => {
    afterEach(() => vi.restoreAllMocks());

    it("adds the tab, whose room list is the rooms of the vault", () => {
        const renderer = vi.spyOn(ModuleApi.instance.navigation, "registerLocationRenderer");
        const item = vi.spyOn(ModuleApi.instance.extras, "setSpacePanelItem");
        const visible = vi.spyOn(ModuleApi.instance.extras, "getVisibleRoomBySpaceKey");
        registerDocumentVaultTab();

        expect(renderer).toHaveBeenCalledWith(VAULT_TAB, expect.any(Function));
        expect(item).toHaveBeenCalledWith(VAULT_TAB, expect.objectContaining({ label: "Document Vault" }));

        const roomsOf = visible.mock.calls[0][1];
        vi.spyOn(MatrixClientPeg, "get").mockReturnValue({} as MatrixClient);
        vi.mocked(findVaultSpace).mockReturnValue(SPACE);
        vi.mocked(vaultRooms).mockReturnValue([RENT, TAX]);
        expect(roomsOf()).toEqual(["!rent", "!tax"]);
        vi.mocked(findVaultSpace).mockReturnValue(undefined);
        expect(roomsOf()).toEqual([]);
    });
});
