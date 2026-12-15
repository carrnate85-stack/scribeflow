# ScribeFlow

ScribeFlow is a clinical dictation workspace with local and optional cloud recognition. It combines
bundled Whisper speech recognition with an editable note, reusable dot phrases,
structured clinical templates, in-memory PDF parsing, clipboard copy, and
OneDrive shared-library synchronization.

A dot phrase still waiting in the note, such as `.hst` before a study is imported or a Quicktext shortcut that was not expanded, is highlighted in light yellow, and the count is shown beside the word count. The highlight is drawn on screen only. It is not part of the note and is never copied.

**Intake PDF** fills `.pastmedicalhistory` and `.pastsurgicalhistory` from the
intake form. Each history found without a matching template field is appended to the note.

Use **Referral PDF** beside **Intake PDF** to open an editable summary on the right. Edit any section, then click its left arrow to fill the matching dot phrase in your open note. For example, **← .meds** fills medication placeholders with the doses shown. You can also select individual lines or use **Copy summary**. The panel lists available patient demographics, medications and doses, allergies, diagnoses, prior procedures, family history, and social history. It also opens for referrals without a readable patient name. Searchable PDFs are read in the browser. For scanned pages the Windows desktop app uses local OCR.
Check OCR-derived names, drug doses, and allergy reactions against the source.

**Referral PDF** automatically uses the local smart parser for narrative passages. On another Windows x64 PC,
install ScribeFlow, then run **Set Up Smart Referral.cmd** from the installer ZIP once (about 1.1 GB).
The desktop bridge runs Qwen2.5-1.5B-Instruct with llama.cpp on the CPU. Each passage travels over
loopback and an in-memory pipe. The model chooses a section and ScribeFlow trims source wording for the summary.
Review imported histories for omissions and misclassification before signing the note.

When an OpenAI API key is saved, **Referral PDF** offers to read the referral with GPT instead. Choose **Use GPT this time**, **Always use GPT on this device**, or **Read locally**. With GPT, the local bridge sends the referral's full text to OpenAI, including patient information, and asks that the response not be stored. GPT files the referral under the same dot phrases the other imports use: `.name`, `.age`, `.gender`, `.height`, `.weight`, `.bmi`, `.demographics`, `.diagnoses`, `.visitgoals` (reason for referral), `.symptoms`, `.meds`, `.allergies`, `.pastmedicalhistory`, `.pastsurgicalhistory`, `.familyhistory`, `.socialhistory`, `.sleepquestionnaire`, `.ess`, `.hst` (earlier sleep study results), `.cpap` (existing PAP therapy), `.providers`, `.orders`, and `.additional`. ScribeFlow keeps a line only when every word and number in it appears close together in the referral text, and lists what it left out at the top of the **Referral summary**. A referral naming a different patient is refused before anything is sent. If GPT fails, the local reader is used and the summary says so.

Use **Paste context sheet** to import a patient context sheet as text. ScribeFlow names the patient, fills every matching dot phrase in the open note, and opens an editable **Context sheet summary** on the right. Besides the intake fields, the sheet fills `.demographics`, `.diagnoses`, `.visitgoals`, `.symptoms`, `.plato`, `.providers`, `.orders`, `.previousnote`, and `.additional`. `.sleepquestionnaire` holds sleep behaviors, sleep history, prior sleep study, and PAP answers. `.bmi` is calculated from height and weight when the sheet has no BMI. Answers ScribeFlow does not recognize go to `.additional`. Medications and family history marked N/A fill in as "None reported". Sections missing from the paste are listed at the top of the summary, and their dot phrases stay in the note. A sheet for the same patient adds to earlier imports; a sheet for a different patient starts a new note. When a sheet covers several visits, the newest answer to each question wins: the practice's own lists come first, then **Follow-up Forms**, then **Onboarding Forms**. `.ess` is the latest Epworth, never a mix of two forms: ratings and total always come from the same form, as do the PLATO answers, and a BMI printed beside an older weight is recalculated. When one section holds more than one follow-up form, the first one printed is used. A question only the intake form asked keeps its answer, and intake-only sleep answers are listed under "Reported at intake:". A blank answer on a newer form does not erase an older one, so a recorded allergy is never dropped. **HST Data Report** and the matching report under **Prior Sleep Studies** fill `.hst`, and **Compliance** fills `.cpap`, in the same wording as **Paste HST** and **PAP PDF**. **Previous Note** is kept whole in `.previousnote`. Other prior studies, the study report's text ahead of its interpretation, a filled-in prescription, and any value the summaries do not show go to `.additional`, so nothing on the sheet is dropped.

Use **PAP PDF** or **Intake PDF** for a CPAP follow-up form. `.sleepquestionnaire` fills the sleep questions and answers. `.ess` fills the Epworth ratings and the total printed in that section.

PAP compliance reports have a separate local upload control. The `.cpap` field
inserts a concise summary of usage, machine settings, 95th-percentile pressure
when present, 95th-percentile leak, and residual AHI. Intake and PAP imports apply extracted fields immediately, without a review
dialog. **Delete after import** is checked by default on all platforms; uncheck
it to keep original PDFs. Deletion follows a successful import, using filename,
size, and SHA-256 verification.

## Included workflows

### Optional GPT Transcribe dictation

Select **GPT Transcribe** from **Engine** beside **Mic**, enter your OpenAI API key and click **Save key**. Windows protects the key under your account on this PC. On your first recording, choose **Remember on this device** to allow future GPT recordings in this browser profile, or **Allow this session**. Under **API key**, choose **Forget GPT permissions** to restore the dictation and referral prompts. Use **API key** beside **Engine** to replace or remove it. The local bridge sends finished audio clips and vocabulary hints to OpenAI. Whisper remains the default, including for users who previously selected Nemotron.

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

## ScribeFlow Web

ScribeFlow Web is the browser edition published to GitHub Pages from `main`.
It lives side by side with the desktop app in this repository:

- `github-pages/` is the web entry point, built with `pnpm build:web`.
- `app/web-page.tsx` and `app/web-globals.css` are the web edition's page and
  styles. The desktop app uses `app/page.tsx`, `app/hooks/`, `app/lib/`, and
  `app/globals.css`, so changes to one edition do not affect the other.
- `pnpm test:web` and `pnpm test:web:browser` check the web edition.

In ScribeFlow Web, templates, Quicktext, and vocabulary can be created and edited
right on the site with no key. Edits are saved in that browser. To share them
with your other computers, open **Sync setup** once and paste the sync key; any
browser edits waiting are sent immediately. **Copy sync link** in the same panel
copies a private link that turns on sync on another computer in one click.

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

## Development

```sh
pnpm install
pnpm dev
```

Run `pnpm build` for a production build.

Run `pnpm test` before releasing. It runs strict TypeScript checks, lint, the
production build, and behavioral tests covering numeric dictation, patient
changes, immediate import/undo/deletion, and copying during Whisper and Chrome
transcription. Speech services and PDFs in workflow tests use synthetic data.
The existing Windows release workflows run this same command.

`app/hooks` separates dictation, PDF imports, note editing, and shared-library
sync. `app/lib` contains their testable parsing and workflow logic.
Regenerate the checked-in
Cloudflare runtime declarations with `pnpm types:generate` if the runtime
configuration changes.

On Windows, double-click `Launch ScribeFlow.cmd` to start the production build
and the loopback-only Whisper model service in the background, then open it in
Chrome.

## Windows installer and computer transfers

The GitHub repository contains source code and installer-building files only.
It intentionally excludes templates, notes, PDFs, recordings, generated builds,
Node modules, and speech-model files.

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
4. For local dictation on a compatible NVIDIA PC, press **Enter** at **Install Whisper now?**. Setup downloads and verifies the CUDA runtime and Large-v3 model (about 3.8 GB on a new PC). Choose **N** to skip it or install later from the app.
5. ScribeFlow opens when setup finishes. Use its desktop shortcut for future launches.

The installer adds **ScribeFlow Background** to the current user's Windows
Startup folder. At sign-in it starts the loopback-only ScribeFlow services in
the background without opening a browser or checking for updates. Bookmark
`http://127.0.0.1:43110` to open the ready app directly. ScribeFlow uses dedicated
ports 43110–43112 so other development apps can use localhost:3000 alongside it.
The desktop and Start
Menu shortcuts still check for verified updates before opening ScribeFlow.

Installation does not require administrator access. The ScribeFlow installer
stays small and never contains or automatically transfers the approximately
3.2 GB speech model. You can install Whisper during setup or from the app.
Automatic app updates run without the setup prompt. App upgrades preserve Whisper and local runtime settings under
`%LOCALAPPDATA%\ScribeFlow`. Saved notes and reusable templates live under
`OneDrive\Documents\ScribeFlow`; patient notes, PDFs, audio, templates, and
browser storage are never included in the installer.

Each normal ScribeFlow launch checks this public repository's latest Release.
When a newer version is available, the launcher downloads both the installer
and its SHA-256 file, verifies the package, applies the update, and then opens
ScribeFlow. Installation is retried up to three times, the downloaded version
is verified after replacement, and a failed replacement restores the previous
working version. Update stages and errors are recorded under
`%LOCALAPPDATA%\ScribeFlow\runtime` and appear in the in-app Shared library
panel. If GitHub is unavailable, the update is skipped and the installed
version opens normally.

Owner-created `agent/*` pull requests are built and tested automatically. A
verified update is marked ready and squash-merged without requiring a manual
button click. App changes must increase the version in `package.json`.

Every merged app version on `main` automatically receives its matching Git tag,
verified Windows installer, SHA-256 file, and GitHub Release. This is the
Release checked by installed desktop shortcuts, so a pushed update cannot remain
stranded in an unpublished draft pull request.

Native Whisper remains a separate local component even though its controls are
built into ScribeFlow. This keeps large model files out of GitHub and out of app
updates. ScribeFlow compares the installed Whisper manifest with the version
expected by the current app. When a future verified runtime or model update is
available, the app keeps dictation working, shows a persistent notice, and asks
**Update Whisper?** with **Yes, update Whisper** and **No, not now** choices.
Choosing **No** closes the prompt for that session while leaving the update
button visible. For troubleshooting, the same verified installer can be run
directly:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-native-whisper.ps1
```

The runtime, weights, logs, caches, and temporary service state are kept
outside OneDrive under
`%LOCALAPPDATA%\ScribeFlow\native-whisper`. The native inference service binds
only to `127.0.0.1:43112`; the local document bridge remains on
`127.0.0.1:43111`. Audio is submitted as an in-memory WAV buffer and the native
server's file converter is disabled, so dictation is not written to disk.
Runtime model loading has no remote fallback, and the app response has a
content security policy that blocks other outbound connections.

When **Delete after import** is selected, the app verifies the selected file
again before asking the browser to remove it. If that operation is unavailable, the loopback
service can delete the exact matching PDF from the user's Downloads folder only
after verifying its filename, byte size, and SHA-256 hash. No PDF content is
uploaded to the service or retained.

## Clinical use

Notes remain in memory and are copied to the clipboard when requested; the
note editor does not save them to app storage. Whisper and Chrome offline process microphone audio locally. If you enable GPT Transcribe, ScribeFlow sends audio clips and vocabulary hints to OpenAI, including any patient information in them. The transcription request excludes imported PDFs and the note editor contents. If you allow GPT for a referral, ScribeFlow sends that referral's text to OpenAI. ScribeFlow marks a changed note as
**Not copied**, confirms when it has been copied, and warns before an uncopied
note is discarded by starting over, replacing it with a template, refreshing,
or closing the page.

The active intake patient appears above the note. PAP PDFs import without a
patient-name check or prior intake and preserve existing patient details.
HST reports require a matching patient name. Applying an intake clears previously associated PAP
and HST fields; applying a different patient's intake explicitly starts a new
note. If that would discard an uncopied note, ScribeFlow asks before clearing it.
Changing notes invalidates pending imports and transcription results.
Name matching is a guard against obvious mismatches, not a unique patient ID.

**Undo import** restores the prior note and extracted fields while the note
has not been edited further. It does not recover deleted PDFs and does not
restore a previous patient's note after a patient switch. All import and undo
data stays in memory.

**Finish dictation and copy** stops recording and waits for final transcription
before reading the completed editor. Transcription failures, clipboard failures,
and patient changes cannot mark an incomplete or different note as copied.
Dictation formatting preserves decimal doses, measurements, and numeric ratios.
Library files can be synced by OneDrive independently of local speech processing.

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
`OneDrive\Documents\ScribeFlow` root; no second local Documents path is used
when OneDrive is available. The selected dictation engine and microphone remain
local to each PC. Do not place patient identifiers in reusable configuration
items. Status wording such as **Saved in OneDrive folder** confirms the local
file write only; Microsoft OneDrive controls and reports the separate cloud
upload state.

Only use OneDrive for protected health information when that account and your
organization's configuration are approved for that purpose.

Review all generated text before clinical use and complete your organization's
privacy, security, and compliance review before entering protected health
information.
