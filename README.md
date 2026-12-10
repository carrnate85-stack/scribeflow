# ScribeFlow

ScribeFlow is a focused, locally processed clinical dictation workspace. It combines
bundled Whisper speech recognition with an editable note, reusable dot phrases,
structured clinical templates, in-memory PDF parsing, clipboard copy, and
OneDrive shared-library synchronization.

PDF templates can use `.pastmedicalhistory` to insert the Past Medical History
section extracted from an onboarding form.

In ScribeFlow Web, **Paste context sheet** imports a patient context sheet as
text. It names the patient and fills every matching dot phrase in the open
note. Besides the intake fields, the sheet fills `.pastsurgicalhistory`,
`.demographics`, `.diagnoses`, `.visitgoals`, `.symptoms`, `.plato`,
`.providers`, `.orders`, `.previousnote`, and `.additional`. `.bmi` is
calculated from height and weight when the sheet has no BMI. Answers ScribeFlow
does not recognize go to `.additional`. Medications and family history marked
N/A fill in as "None reported". Sections missing from the paste are named in
the import message, and their dot phrases stay in the note. When a sheet covers
several visits, the newest answer to each question wins: the practice's own
lists, then Follow-up Forms, then Onboarding Forms. The sheet's HST data and
matching study report fill `.hst`, and its Compliance section fills `.cpap`. Answers that
belong together, such as Epworth ratings and their total, always come from one
form.

A dot phrase still waiting in the note is highlighted in light yellow, and the
count is shown beside the word count. The highlight is drawn on screen only. It
is not part of the note and is never copied.

PAP compliance reports have a separate local upload control. The `.cpap` field
inserts a concise summary of usage, machine settings, 95th-percentile pressure
when present, 95th-percentile leak, and residual AHI. The original PAP PDF is
permanently deleted after a successful scan using filename, size, and SHA-256
verification.

## Included workflows

- Start and stop dictation with the microphone control or the backquote key
  (`` ` ``).
- Choose **Whisper Large-v3 local** (default) or the optional Chrome offline
  speech pack. It uses the full unquantized Large-v3 model through native CUDA,
  with English-only, accuracy-focused five-beam decoding.
- See a revisable live Whisper preview about every 2.5 seconds while speaking;
  finalized text is committed after a pause. Abnormal three-or-more phrase
  repetitions, end-of-speech sign-offs, and common subtitle-credit
  hallucinations are removed before they enter the note.
- Dictation continues in lowercase when inserted mid-sentence, capitalizes only
  at the beginning of a note or after sentence-ending punctuation, and retains
  single commas recognized within speech. Repeated comma runs and automatic
  trailing commas are removed.
- Type a shortcut such as `.normalexam` followed by Space to expand quicktext.
- Start from SOAP, follow-up, consultation, or procedure templates.
- Create personal quicktexts that persist in the browser.
- Copy the completed note to the clipboard for use in the destination record.

## Development

```sh
pnpm install
pnpm dev
```

Run `pnpm build` for a production build.

On Windows, double-click `Launch ScribeFlow.cmd` to start the production build
and the loopback-only Whisper model service in the background, then open it in
Chrome.

## Windows installer and computer transfers

The GitHub repository contains source code, installer-building files, and a
deliberately public non-patient starter/fallback library for the web edition.
It excludes patient notes, PDFs, recordings, local desktop templates, generated
builds, Node modules, and speech-model files. Never put patient information in
`public/shared-library.json` or any other repository file.

Create a per-user Windows installer with:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-portable-installer.ps1
```

The package is written to
`Downloads\ScribeFlow-Windows-Online-Installer.zip`. It includes the production
build and a verified portable Node.js runtime, but not the multi-gigabyte speech
model. On the destination computer:

1. Download the installer ZIP from the repository's **Releases** page.
2. Extract the complete ZIP.
3. Double-click `Install ScribeFlow.cmd`.
4. Open ScribeFlow from its desktop shortcut.
5. If Whisper is not present, ScribeFlow recommends it in the app. Click
   **Install Whisper** and keep ScribeFlow open during the verified download.

The installer adds **ScribeFlow Background** to the current user's Windows
Startup folder. At sign-in it starts the loopback-only ScribeFlow services in
the background without opening a browser or checking for updates. Bookmark
`http://127.0.0.1:3000` to open the ready app directly. The desktop and Start
Menu shortcuts still check for verified updates before opening ScribeFlow.

Installation does not require administrator access. The ScribeFlow installer
stays small and never contains or automatically transfers the approximately
3.2 GB speech model. Whisper downloads only after the in-app recommendation is
accepted. App upgrades preserve Whisper and local runtime settings under
`%LOCALAPPDATA%\ScribeFlow`. Reusable desktop templates and writing tools stay
under `OneDrive\Documents\ScribeFlow` so they can be shared between PCs.
Patient notes, PDFs, audio, templates, and browser storage are never included
in the installer.

Each normal ScribeFlow launch checks this public repository's latest Release.
When a newer version is available, the launcher downloads both the installer
and its SHA-256 file, verifies the package, applies the update, and then opens
ScribeFlow. The ZIP and every payload file are checked against a complete,
version-bound manifest before replacement. Installation is retried up to three
times, the installed version and loopback health endpoint are verified, and a
failed or interrupted replacement restores the last working version. Update,
install, launch, and Whisper maintenance use coordinated single-instance locks
and identity-checked process records. Installer output, update stages, and
errors are recorded under
`%LOCALAPPDATA%\ScribeFlow\runtime` and appear in the in-app Shared library
panel. Only the newest verified update archive is retained; older update trees
are removed after a healthy install. If GitHub is unavailable, the update is
skipped and the installed version opens normally.

Owner-created `agent/*` pull requests are linted, type-checked, audited, built,
and tested with read-only credentials. A separate trusted workflow that never
checks out or runs proposed code merges the exact validated commit. Workflow
changes intentionally require a privileged review instead of being
auto-merged. Release changes must increase the version in `package.json`.

Every merged app version on `main` automatically receives its matching Git tag,
verified Windows installer, SHA-256 file, build-provenance attestation, and
immutable GitHub Release. Building runs without publish credentials; a separate
publish job rechecks the checksum and never overwrites a different release
asset. This is the Release checked by installed desktop shortcuts, so a pushed
update cannot remain stranded in an unpublished draft pull request.

Native Whisper remains a separate local component even though its controls are
built into ScribeFlow. This keeps large model files out of GitHub and out of app
updates. ScribeFlow compares the installed Whisper manifest with the version
expected by the current app. When a future verified runtime or model update is
available, the app keeps dictation working, shows a persistent notice, and asks
**Update Whisper?** with **Yes, update Whisper** and **No, not now** choices.
Choosing **No** closes the prompt for that session while leaving the update
button visible. New Whisper files must answer their random private health route
before their manifest becomes current; the prior runtime and model are retained
until that succeeds. A damaged or unsupported Whisper install shows a repair
notice but never prevents the main note editor from opening. For troubleshooting,
the same verified installer can be run
directly:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-native-whisper.ps1
```

The runtime, weights, logs, caches, and temporary service state are kept
outside OneDrive under
`%LOCALAPPDATA%\ScribeFlow\native-whisper`. The native inference service binds
only to `127.0.0.1:3002` behind a new random 256-bit request path each time it
starts. The browser never receives that path or connects to port 3002; it uses
the origin-checked local bridge on `127.0.0.1:3001`, which relays only the
health check and in-memory transcription request. Audio is submitted as an
in-memory WAV buffer and the native server's file converter is disabled, so
dictation is not written to disk. Runtime model loading has no remote fallback,
and the app response has a content security policy that blocks other outbound
connections.

When PDF auto-delete is checked, the app first asks the browser to remove the
selected file handle. If that browser operation is unavailable, the loopback
service can delete the exact matching PDF from the user's Downloads folder only
after verifying its filename, byte size, and SHA-256 hash. No PDF content is
uploaded to the service or retained.

## Clinical use

Notes remain in memory and are copied to the clipboard when requested; the
note editor does not save them to app storage. Microphone samples, parsed PDF
values, and PDFs are not written to app storage or transmitted. Audio samples
are cleared after local transcription. ScribeFlow marks a changed note as
**Not copied**, confirms when it has been copied, and warns before an uncopied
note is discarded by starting over, replacing it with a template, refreshing,
or closing the page.

The desktop app has no note-save service. Older installations may have created
a `Notes` folder under the OneDrive shared folder; check its contents before
removing it. The current note is lost when cleared or closed unless copied.

Templates and up to 20 timestamped recovery copies are protected under
`OneDrive\Documents\ScribeFlow\Templates`, so they can follow the signed-in
OneDrive account to another PC. A valid legacy template vault is migrated from
`%LOCALAPPDATA%\ScribeFlow` once, verified, and then removed from the old local
location. The browser copy remains an additional fallback, and the newest
valid copy is restored when the app starts. Quicktexts, vocabulary corrections,
and up to 20 timestamped recovery copies are synced through
`OneDrive\Documents\ScribeFlow\Writing Tools\writing-tools.json`. Existing
browser Quicktext and vocabulary entries are merged into this shared copy the
first time the updated app runs on each PC. ScribeFlow checks the same shared
root every five seconds and whenever its window regains focus, so changes made
on another PC appear without restarting. A compact **Shared library** button in
the top bar opens the full status panel with the last check, last saved time,
last-writing PC, update health, conflict count, and a **Sync now** control.
Writes use a three-way merge: unrelated changes from
two PCs are combined, while competing edits receive a visible conflict copy.
Full base, local, remote, and merged copies are retained under the corresponding
local OneDrive `Conflicts` folder instead of silently overwriting data.
Templates, Quicktext, and vocabulary all use the single
`OneDrive\Documents\ScribeFlow` shared root. ScribeFlow first respects Windows' configured
Documents location; if it must choose between additional OneDrive roots, a
business account is preferred over a personal account. The selection is saved
and displayed so it cannot silently change. The selected dictation engine and
microphone remain local to each PC. Do not place patient identifiers in
reusable configuration items. Status wording such as **Saved in OneDrive
folder** confirms the local file write only; Microsoft OneDrive controls and
reports the separate cloud upload state.

The GitHub Pages web edition automatically shares only templates, Quicktext,
and vocabulary through a claimed MantleDB library. The reusable library is
publicly readable, but saving requires the private owner key stored only in
that browser. A one-time setup link can put the key into a new browser; the key
is removed from the address immediately and is sent only with library writes.
Never publish or commit that setup link.

The site checks for changes when it opens, when it regains focus, on request,
and at a throttled five-minute interval. Each browser writes a separate public
library record, protected by the private owner write key, so one PC cannot
replace another PC's full library. Item-level versions and deletion tombstones
are merged deterministically; ambiguous edits are preserved as visible conflict
copies. The original single library record remains only as a compatibility
cache. During the transition, a write from an already-open older ScribeFlow tab
is fingerprinted and imported once: additions are kept and competing edits are
preserved as conflict copies instead of allowing the older full record to erase
newer v2 items. V2-written fingerprints make the scheduled retention rewrite a
no-op rather than a new edit. Same-browser writes are serialized with the
browser's Web Locks API. A failed save remains marked as unsynced and cannot be
replaced by an older fallback. The browser retains ten recovery snapshots and
can export or restore the reusable library. Remote
template HTML is reduced to a small inert formatting allowlist before display
or clipboard use. The scheduled retention refresh uses the private write key,
validates the complete current payload, and never substitutes a stale fallback
after a failed read.

Clinical note text, pasted intake or HST text, PDF contents, PDF measurements,
and recordings are not included in the shared payload and are not visible to
another person visiting the site. The web note editor disables browser
spellcheck and common writing-assistant integrations, but Dragon, browser
extensions, clipboard history/cloud sync, and other software remain governed
by their own privacy settings. Never place patient identifiers or protected
health information in templates, Quicktext, or vocabulary.

Only use OneDrive for protected health information when that account and your
organization's configuration are approved for that purpose.

Review all generated text before clinical use and complete your organization's
privacy, security, and compliance review before entering protected health
information.
