import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("preserves local services and installer integrity checks", async () => {
const launcher = await readFile(
    new URL("../scripts/launch-scribeflow.ps1", import.meta.url),
    "utf8",
  );
const startLauncher = await readFile(
    new URL("../scripts/start-scribeflow.ps1", import.meta.url),
    "utf8",
  );
const appUpdater = await readFile(
    new URL("../scripts/update-scribeflow.ps1", import.meta.url),
    "utf8",
  );
const whisperInstaller = await readFile(
    new URL("../scripts/install-local-whisper.ps1", import.meta.url),
    "utf8",
  );
const nativeWhisperInstaller = await readFile(
    new URL("../scripts/install-native-whisper.ps1", import.meta.url),
    "utf8",
  );
const whisperReleaseManifest = await readFile(
    new URL("../scripts/whisper-release.json", import.meta.url),
    "utf8",
  );
const whisperReleaseUtils = await readFile(
    new URL("../scripts/whisper-release-utils.mjs", import.meta.url),
    "utf8",
  );
const localModelServer = await readFile(
    new URL("../scripts/local-model-server.mjs", import.meta.url),
    "utf8",
  );
const librarySyncUtils = await readFile(
    new URL("../scripts/library-sync-utils.mjs", import.meta.url),
    "utf8",
  );
const portableWebServer = await readFile(
    new URL("../scripts/portable-web-server.mjs", import.meta.url),
    "utf8",
  );
const installerBuilder = await readFile(
    new URL("../scripts/build-portable-installer.ps1", import.meta.url),
    "utf8",
  );
const installer = await readFile(
    new URL("../installer/Install-ScribeFlow.ps1", import.meta.url),
    "utf8",
  );
const uninstaller = await readFile(
    new URL("../scripts/uninstall-scribeflow.ps1", import.meta.url),
    "utf8",
  );
const installerWorkflow = await readFile(
    new URL(
      "../.github/workflows/build-windows-installer.yml",
      import.meta.url,
    ),
    "utf8",
  );
const worker = await readFile(
    new URL("../worker/index.ts", import.meta.url),
    "utf8",
  );
assert.match(whisperInstaller, /onnx-community\/whisper-large-v3-ONNX/);
assert.match(whisperInstaller, /encoder_model_q4f16\.onnx/);
assert.match(whisperInstaller, /decoder_model_merged_q4f16\.onnx/);
assert.match(whisperInstaller, /No audio was uploaded/);
assert.match(nativeWhisperInstaller, /whisper-release\.json/);
assert.match(nativeWhisperInstaller, /Stop-InstalledWhisper/);
assert.match(nativeWhisperInstaller, /whisperReleaseVersion/);
assert.match(nativeWhisperInstaller, /unquantized = \$true/);
assert.match(nativeWhisperInstaller, /remoteModelsAllowed = \$false/);
assert.match(nativeWhisperInstaller, /No audio was uploaded/);
assert.match(
    whisperReleaseManifest,
    /AD82BF6A9043CEED055076D0FD39F5F186FF8062/,
  );
assert.match(
    whisperReleaseManifest,
    /whisper-cublas-12\.4\.0-bin-x64\.zip/,
  );
assert.match(whisperReleaseManifest, /whisper-large-v3-r2/);
assert.match(whisperReleaseUtils, /isInstalledWhisperReleaseCurrent/);
assert.match(whisperReleaseUtils, /validateWhisperRelease/);
assert.match(localModelServer, /server\.listen\(port, host/);
assert.match(localModelServer, /const host = "127\.0\.0\.1"/);
assert.match(localModelServer, /process\.env\.SCRIBEFLOW_MODEL_PORT/);
assert.match(localModelServer, /const modelRoot = resolve\(dataRoot, "models"\)/);
assert.match(localModelServer, /allowedOrigins/);
assert.match(localModelServer, /process\.env\.LOCALAPPDATA/);
assert.match(localModelServer, /process\.env\.SCRIBEFLOW_DOCUMENTS_ROOT/);
assert.match(
    localModelServer,
    /const notesRoot = resolve\(documentsRoot, "Notes"\)/,
  );
assert.match(
    localModelServer,
    /const templatesRoot = resolve\(documentsRoot, "Templates"\)/,
  );
assert.match(
    localModelServer,
    /const templateBackupsRoot = resolve\(templatesRoot, "Backups"\)/,
  );
assert.match(localModelServer, /migrateLegacyTemplates\(\)/);
assert.match(
    localModelServer,
    /url\.pathname === "\/documents\/save-note"/,
  );
assert.match(localModelServer, /url\.pathname === "\/config\/templates"/);
assert.match(
    localModelServer,
    /url\.pathname === "\/config\/writing-tools"/,
  );
assert.match(localModelServer, /url\.pathname === "\/config\/status"/);
assert.match(
    localModelServer,
    /readFileSync\(path, "utf8"\)\.replace\(\/\^\\uFEFF\//,
  );
assert.match(localModelServer, /writeConflictArchive/);
assert.match(localModelServer, /reconcileTemplatePayload/);
assert.match(localModelServer, /reconcileWritingToolsPayload/);
assert.match(librarySyncUtils, /mergeCollectionThreeWay/);
assert.match(librarySyncUtils, /delete-versus-edit/);
assert.match(
    localModelServer,
    /const writingToolsRoot = resolve\(documentsRoot, "Writing Tools"\)/,
  );
assert.match(localModelServer, /writing-tools\.json/);
assert.match(localModelServer, /writeDurableWritingTools/);
assert.match(localModelServer, /writing-tools-\$\{Date\.now\(\)\}\.json/);
assert.match(localModelServer, /if \(backups\.length === 0\)/);
assert.match(localModelServer, /backups\.slice\(20\)/);
assert.match(localModelServer, /deleteVerifiedPdf\(downloadsRoot, payload\)/);
assert.match(localModelServer, /\/files\/delete-uploaded-pdf/);
assert.match(localModelServer, /url\.pathname === "\/whisper\/install"/);
assert.match(
    localModelServer,
    /url\.pathname === "\/whisper\/install-status"/,
  );
assert.match(localModelServer, /spawn\(\s*"powershell\.exe"/);
assert.match(localModelServer, /startNativeWhisperService/);
assert.match(localModelServer, /nativeWhisperPidFile/);
assert.match(localModelServer, /status: "update_available"/);
assert.match(localModelServer, /isInstalledWhisperReleaseCurrent/);
assert.match(localModelServer, /migrateLegacyWhisperManifest/);
assert.match(localModelServer, /migratedLegacyInstall: true/);
assert.match(localModelServer, /replace\(\/\^\\uFEFF\//);
assert.match(localModelServer, /origin \|\| !allowedOrigins\.has\(origin\)/);
assert.doesNotMatch(localModelServer, /\/config\/(?:notes|audio|pdf)/);
assert.match(localModelServer, /!url\.pathname\.startsWith\("\/models\/"\)/);
assert.match(
    worker,
    /"connect-src 'self' http:\/\/127\.0\.0\.1:43111 http:\/\/127\.0\.0\.1:43112"/,
  );
assert.match(worker, /"object-src 'none'"/);
assert.match(launcher, /\$selectedPort = 43110/);
assert.match(launcher, /\$modelPort = 43111/);
assert.match(launcher, /\$nativeWhisperPort = 43112/);
assert.match(launcher, /\$env:LOCALAPPDATA/);
assert.match(launcher, /Get-ScribeFlowDocumentsRoot/);
assert.match(
    launcher,
    /\$env:SCRIBEFLOW_DOCUMENTS_ROOT = \$documentsRoot/,
  );
assert.match(launcher, /whisper-release\.json/);
assert.match(launcher, /\$nativeWhisperModelFileName/);
assert.match(launcher, /\$nativeWhisperRuntimeVersion/);
assert.match(launcher, /whisper-server\.exe/);
assert.match(launcher, /"--beam-size", "5"/);
assert.match(launcher, /"--host", "127\.0\.0\.1"/);
assert.match(launcher, /local-model-server\.mjs/);
assert.match(launcher, /portable-web-server\.mjs/);
assert.match(launcher, /portableNodeDirectory/);
assert.match(launcher, /Join-Path \$portableNodeDirectory "node\.exe"/);
assert.match(launcher, /http:\/\/127\.0\.0\.1:\$Port\/health/);
assert.match(
    launcher,
    /http:\/\/127\.0\.0\.1:\$Port\/\?launch=\$launchToken/,
  );
assert.match(launcher, /ToUnixTimeMilliseconds/);
assert.doesNotMatch(launcher, /http:\/\/localhost:\$Port/);
assert.match(launcher, /WindowStyle Hidden/);
assert.match(launcher, /ScribeFlow will offer to install it inside the app/);
assert.doesNotMatch(launcher, /3000\.\.3010/);
assert.doesNotMatch(launcher, /Find-Pnpm|wrangler/);
assert.match(portableWebServer, /createServer/);
assert.match(portableWebServer, /127\.0\.0\.1/);
assert.match(portableWebServer, /dist", "client"/);
assert.match(installerBuilder, /includesPatientData = \$false/);
assert.match(installerBuilder, /ggml-large-v3\.bin/);
assert.match(installerBuilder, /app-version\.json/);
assert.match(installerBuilder, /whisper-release\.json/);
assert.match(installerBuilder, /whisper-release-utils\.mjs/);
assert.match(installerBuilder, /document-storage-utils\.mjs/);
assert.match(installerBuilder, /library-sync-utils\.mjs/);
assert.match(installerBuilder, /assets\\ScribeFlow\.ico/);
assert.match(installerBuilder, /ScribeFlow-Windows-Online-Installer\.zip\.sha256/);
assert.match(installer, /\$installRoot = Join-Path \$programsRoot "ScribeFlow"/);
assert.match(installer, /Templates sync through Documents\\ScribeFlow/);
assert.match(installer, /Whisper is kept separately/);
assert.match(installer, /whisper-release\.json/);
assert.match(installer, /document-storage-utils\.mjs/);
assert.match(installer, /library-sync-utils\.mjs/);
assert.match(installer, /Restoring the previous ScribeFlow version/);
assert.match(installer, /verifiedInstalledVersion/);
assert.match(installer, /\$desktopShortcut\.IconLocation = "\$installedIcon,0"/);
assert.match(installer, /\$startMenuShortcut\.IconLocation = "\$installedIcon,0"/);
assert.match(installer, /GetFolderPath\("Startup"\)/);
assert.match(installer, /ScribeFlow Background\.lnk/);
assert.match(
    installer,
    /\$startupShortcut\.Arguments[\s\S]*-NoBrowser[\s\S]*launch-scribeflow\.ps1/,
  );
assert.match(installer, /http:\/\/127\.0\.0\.1:43110/);
assert.match(uninstaller, /ScribeFlow Background\.lnk/);
assert.match(uninstaller, /Remove-Item -LiteralPath \$startupShortcut/);
assert.doesNotMatch(installer, /\$SkipModelDownload/);
assert.match(startLauncher, /update-scribeflow\.ps1/);
assert.match(startLauncher, /launch-scribeflow\.ps1/);
assert.match(
    appUpdater,
    /api\.github\.com\/repos\/\$releaseRepository\/releases\/latest/,
  );
assert.match(appUpdater, /ScribeFlow-Windows-Online-Installer\.zip/);
assert.match(appUpdater, /Get-FileHash[\s\S]*?-Algorithm SHA256/);
assert.match(appUpdater, /Install-ScribeFlow\.ps1/);
assert.match(appUpdater, /attempt \$attempt of 3/);
assert.match(appUpdater, /update-status\.json/);
assert.match(appUpdater, /Installed version verification failed/);
assert.match(appUpdater, /Local\\ScribeFlowUpdater/);
assert.match(appUpdater, /WaitOne\(\[TimeSpan\]::FromMinutes\(3\)\)/);
assert.match(appUpdater, /ReleaseMutex\(\)/);
assert.match(appUpdater, /Remove-ScribeFlowUpdateDirectory/);
assert.match(appUpdater, /attempt -le 5/);
assert.match(appUpdater, /Another ScribeFlow update is already running/);
assert.match(installerWorkflow, /ScribeFlow-Windows-Online-Installer\.zip\.sha256/);
assert.doesNotMatch(installerBuilder, /templates\.json|Downloads\\.*\.pdf/);
});
