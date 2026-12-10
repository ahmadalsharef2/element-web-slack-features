# Paper documents in Matrix rooms: plan

## The idea

Paper post is scanned with the phone and kept in Matrix rooms on a homeserver Ahmad runs himself, one room per
category (Miete, Rundfunkbeitrag, Krankenversicherung, …) inside a space "Document Vault". The Document Vault tab scans or uploads a
document and suggests its room from the words in it. Each letter is found again by the words in it, from any device.

The rooms are **end-to-end encrypted**. The server keeps the letters but cannot read them, so it cannot search them
either: every search happens on a device, over an index that device keeps. The text of a picture is read on the
device that sends it, travels inside the encrypted event, and is never seen by the server.

It is built in steps, and each step has to prove itself before the next one starts:

1. **Read the text on upload; search it on Desktop.** Desktop already has a search index for encrypted rooms
   (Seshat). The text goes in a field of the event that no client shows, and Desktop's index reads it.
2. **The Document Vault tab** (built). Scan a letter of several pages into one PDF, or upload files of any kind;
   the text is read on the device and the room whose name appears in it is suggested.
3. **Search on web and phone.** An index in the browser, so encrypted rooms can be searched without Desktop. It
   serves every encrypted room, not only documents.
4. **More in the tab**: a search box over the documents' text, thumbnails, copies to a second room, and the text of
   scanned PDFs.

After step 1 comes showing it to the CEO, with the store of real letters as the proof. The rest of what could follow
is under "Later" below.

Official post over Matrix (letters from an authority arriving in a room, with legal effect) is not part of any step.
It needs a law that recognises the channel, a verified identity and a legal proof of delivery, none of which Matrix
defines today. The data kept for each letter should still leave room for a letter that arrives through a channel
instead of a scanner.

## Where the text goes

The text read from a picture goes in the event's content under `com.ahmadalsharef.libermsg.text`, not in `body`.
The caption stays what the person typed, and notifications and the room list preview do not show the letter.

Search does not read that field by itself: the homeserver and Seshat both search `body` only. So the index is handed
a copy of the event whose `body` is the caption followed by the text (see step 1). In an unencrypted room the
server's search would not find the text; document rooms are encrypted, so this does not matter.

The name of the field uses a domain Ahmad owns. It can change while there are no letters stored; after that, a
reader has to accept both names.

## Rooms and categories: plain Matrix

Nothing new is defined: no event types, no fields beyond the text of step 1. Everything is a thing every Matrix
client already has.

- **A category is a room, and its name is what the app looks for.** A room named "Rundfunkbeitrag" gets the letters
  that contain "Rundfunkbeitrag". So a room is best named after a word its letters contain. The person renames, adds
  and deletes rooms in the usual way, so the categories are theirs, not the app's.
- **The space "Document Vault" holds the category rooms.** The tab finds it by that name, so nothing new is defined;
  renaming the space takes its rooms out of the vault. The space also shows in the space bar, next to the tab.
- **A letter in two categories** goes to the room that fits best. If the person ticks a second room, a copy goes
  there too (like forwarding). One copy is the usual case; search finds a letter whichever room it is in.
- **Private, with one caveat**: the rooms are invite-only and encrypted, so only the person reads the letters. The
  name of a room is a state event, which Matrix does not encrypt: the homeserver can read it. On a
  homeserver Ahmad runs himself, that is himself.

Matrix also has a room topic, a room _type_ (set once, when the room is created; `m.space` is the only standard one)
and room tags. None of them is needed: the name says what a room holds, the space says it is a document room.

### Room names that work

The vault starts empty, and a new category is made when a document is sent to it. Names like these work, because
letters of that kind contain them; the person adds any other ("Patent", for
example). Each name is a word the letters of that kind contain.

| Room            | Catches, for example                                     |
| --------------- | -------------------------------------------------------- |
| Miete           | Miete, Mieterhöhung                                      |
| Nebenkosten     | Nebenkostenabrechnung                                    |
| Rundfunkbeitrag | every letter of the Beitragsservice (ARD, ZDF)           |
| Steuer          | Steuerbescheid, Einkommensteuer, Lohnsteuerbescheinigung |
| Gehalt          | Gehaltsabrechnung                                        |
| Rente           | Rentenversicherung, Renteninformation                    |
| Krankenkasse    | AOK, Techniker Krankenkasse, Barmer, DAK                 |
| Versicherung    | Haftpflicht-, Hausrat-, Kfz-, Lebensversicherung         |
| Arzt            | Arztbrief, Arztrechnung                                  |
| Zahnarzt        | Zahnarztrechnung, letters of the dentist                 |
| Bank            | Kontoauszug of a bank, Bankverbindung                    |
| Strom           | Stromrechnung, Stromvertrag                              |
| Kindergeld      | letters of the Familienkasse                             |
| Rechnung        | any bill no other room took                              |

## Step 1: read the text on upload, search it on Desktop

**What the user does**: opens a room (for example "Steuer"), taps attach, takes a photo of the
letter or picks a picture, and sends it. The app reads the text from the picture on the device and sends it inside
the event. On Desktop, the room's search finds the letter by any word in it.

**Current state**:

- The upload dialog has a caption, which `ContentMessages.sendContentToRoom` puts in `body`, moving the file name to
  `filename` (MSC2530). Only the first file of an upload gets the caption (`sendContentListToRoom`).
- The upload dialog can already crop and draw on a picture (`fork/image-edit/`).
- Desktop's index: `EventIndex.ts` turns every event it indexes into JSON in one place, `eventToJson`, for both live
  events and the crawler. The index holds encrypted rooms only. The file panel of an encrypted room is filled from
  the index too (`loadFileEvents`).
- `BasePlatform.getEventIndexingManager` returns `null`; only `ElectronPlatform` has an index (`SeshatIndexManager`).
- The content security policy allows WebAssembly and workers from the app's own origin (`vector/index.html`).
- The Android app is the built web app inside Capacitor (`apps/mobile/`).

**Files**:

- New: `apps/web/src/fork/documents/readImageText.ts`, `documentText.ts`, `DocumentTextOption.tsx`, with tests
- `apps/web/src/components/views/dialogs/UploadConfirmDialog.tsx` (the option, and one text per file)
- `apps/web/src/ContentMessages.ts` (`sendContentListToRoom`, `sendContentToRoom`)
- `apps/web/src/indexing/EventIndex.ts` (`eventToJson`, `loadFileEvents`)
- `apps/web/src/settings/Settings.tsx` (labs flag), `docs/labs.md`
- `apps/web/webpack.config.ts` (copies the recognition files into the build)
- `apps/web/package.json`: `tesseract.js`, `tesseract.js-core`, `@tesseract.js-data/deu`, `@tesseract.js-data/eng`

**Steps**:

1. Labs flag `feature_document_text` (`LabGroup.Messaging`, off by default).
2. `readImageText.ts`: reads the text of a list of pictures with tesseract.js, loaded with a dynamic `import()` so it
   stays out of the main bundle. One worker reads all the pictures of an upload. A picture is scaled down to 2500 px
   on its long side first, to keep a phone fast. The worker, the WebAssembly core (LSTM only) and the language files
   (`deu`, `eng`, `best_int`) are copied into the build under `tesseract/` and loaded from the app's own origin,
   never from a CDN. A picture that cannot be read gets no text; reading never stops a picture being sent.
3. Upload dialog: with the flag on and at least one picture in the upload, a checkbox "Read the text in pictures, so
   search can find them". It starts ticked; the last choice is kept on the device. On Upload (or Schedule) the dialog
   reads the pictures, shows "Reading text… 1 of 3", and then hands back one text per file.
4. `sendContentListToRoom` passes each file its text, and `sendContentToRoom` puts it in the event under
   `com.ahmadalsharef.libermsg.text`, cut at 30 000 characters (an event may not be larger than 65 KB).
5. `eventToJson` hands the index a copy whose `body` is the caption and the text, with the file name in `filename`.
   A search result then shows the picture with the text under it, which shows why it matched. `loadFileEvents` puts
   the original `body` back, so the file panel does not show the text.
6. Tests: vitest for `readImageText` (tesseract.js mocked), for the content helpers, for the dialog option
   (checkbox, progress, failure), for one text per file in `ContentMessages`, and for `eventToJson` and
   `loadFileEvents`.
7. `pnpm i18n`, a row in `FORK_CHANGES.md`, the flag in `docs/labs.md`.

**The server for the proof** (not part of this repo): Synapse in Docker on the laptop. The phone reaches it over
Tailscale; `tailscale serve` gives it HTTPS, which Android needs.

**The proof is done when**: 20 real letters are scanned from the phone into encrypted rooms, each one is found on
Desktop by a word that appears only in it, and reading one page on the phone takes a few seconds.

**Difficulty**: small to medium. **Server dependency**: none.

**Gotchas**:

- tesseract.js fetches its worker, core and language files from a CDN unless all three paths are set. The content
  security policy blocks the CDN anyway, and Desktop serves the app from `vector://vector`. The paths are made
  absolute from the page's address, because the worker resolves them against its own.
- The core files are about 4 MB each and the language files 1.3 MB (`deu`) and 2.9 MB (`eng`). They load on first
  use, not at start; the language files are then kept in the browser's IndexedDB.
- tesseract reads plain letters well and tables badly. That is enough to find a letter. Values from tables wait for
  a better engine (see "Later").
- A photo taken at an angle or in bad light reads badly. The crop tool in the dialog helps; there is no automatic
  straightening in this step.
- Pictures the browser cannot draw (HEIC from an iPhone, in Chrome) get no text.
- Taking the photo: the attach button's file input opens Android's chooser. Whether the chooser offers the camera
  inside the Capacitor shell, with no `CAMERA` permission in the manifest, has to be tried on a phone.
- Seshat may not match German word forms ("Bescheid" against "Bescheide"). Try it with real letters.
- Letters sent before the flag was on have no text. Desktop could read them while it crawls; not in this step.
- Other clients (Element X, upstream Element) ignore the field: they show the picture and nothing else.
- `UploadConfirmDialog.tsx`, `ContentMessages.ts` and `EventIndex.ts` are upstream files. The new code lives in
  `fork/documents/`; each of them gets only the few lines that call into it.

## Step 2: the Document Vault tab (built)

A tab in the space bar, registered like the bytEM tab, with its code in `fork/vault/`. Its room list is the rooms of
the space "Document Vault"; the first time, the tab offers to create the space.

**What the user does**:

- **Scan**: the phone's camera opens (`<input capture>`, so no native plugin and no `CAMERA` permission). Each photo
  is a page; "Take another page" adds one, "Add pictures" adds pages from the gallery, and a page can be removed.
  "Done" reads the text of every page and puts the pages into one PDF (`scanToPdf.ts`, JPEG pages written into the
  PDF as they are, no PDF library).
- **Upload**: files of any kind, as many as wanted, one document each. Pictures are read by text recognition, PDFs by
  their text layer (pdf.js, run in the page because the content security policy allows no worker of its own), Word
  files with mammoth, web pages and text files as they are. Other files are kept without text.
- Each document shows the start of its text and "Goes to" with the rooms of the vault and "New category…". "Send"
  sends each to its room with its text, as step 1 does; documents for the same new name make one room.

**How it chooses**: on the device, because the server cannot read the text. For each room in the space, its name is
looked for in the text, ignoring case and also inside longer words ("Steuer" in "Steuerbescheid"); names under four
letters only as whole words. The room whose name is found most often is suggested; on a tie the longer name wins, so
"Zahnarzt" beats "Arzt". With no match nothing is chosen, and Send waits until the person chooses.

**Safety**: nothing is sent to a room until this device knows the room is encrypted (`ensureEncrypted`); a new room
is waited for until its encryption arrives.

**Tests**: vitest next to each file in `fork/vault/`, and `playwright/e2e/vault/document-vault.spec.ts` for the whole
path (create the vault, upload into new rooms, the suggestion, a scan of two pages).

**The step is proved when**: of 20 real letters, at least 16 are suggested the right room, and a scan of a letter of
several pages on the phone opens as one PDF.

**Gotchas**:

- A name the letters do not contain ("Gesundheit", "Wohnen") never matches; a room is best named after a word its
  letters contain.
- Whether the camera opens inside the Android app (Capacitor) has to be tried on a phone.
- The upload dialog of step 1 is unchanged; sending a document from a room still works as before.

## Step 3: search on web and phone

A second index manager that runs in the browser, implementing `apps/web/src/indexing/BaseEventIndexManager.ts` and
returned from the web platform (and so from the Android app). It keeps its index in IndexedDB, encrypted on the
device as Seshat's is, with a key the app already keeps for the session. `EventIndex.ts` then crawls and indexes on
the web as it does on Desktop, `eventToJson` included, so documents need nothing more.

To decide before it starts: the search library (a small full-text index in JavaScript, or SQLite with FTS5 in
WebAssembly), how the index is encrypted, how big it may grow on a phone, and German word forms.

**Difficulty**: medium to large. It serves every encrypted room, not only documents.

## Step 4: more in the tab

- A search box over the documents' text, with thumbnails and a filter by date. On Desktop the app's search finds
  them already; on the web it needs step 3.
- A copy to a second room, for a letter of two categories.
- The text of a scanned PDF: draw each page and read it like a picture.
- As pdfdesk does, a scan downloaded as a PDF with its text hidden under the pictures, so it can be searched outside
  the app too.

## Later

- **A better engine**: pdfdesk reads with PaddleOCR, which is Python and has no browser build. Paddle's models can
  run in the browser through onnxruntime-web; that would read tables better, at a larger download. `readImageText`
  is the only place that knows the engine.
- **The Liberbyte-AI-Framework parser** (`extraction/universal_document_parser.py`): better on tables, but it is
  Python and runs on the laptop, not in the app.
- **Exchanging personal data**: a bridge (to bytEM or to another channel, such as a registered delivery service
  under eIDAS) can read the rooms as they are: the room name is the category, the event holds the scan and its text.
  Nothing in steps 1 to 4 depends on it.
- **Values from the letter** (sender, date, amounts, reference numbers), and finer classes
  (Steuerbescheid, Arztbrief).
