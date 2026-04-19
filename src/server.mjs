import AdmZip from "adm-zip";
import express from "express";
import fsAsync from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { fileURLToPath } from "node:url";
import multer from "multer";

import { CertificateStore } from "./lib/certificate-store.mjs";
import { ConfigStore } from "./lib/config-store.mjs";
import { defaultConfig } from "./lib/defaults.mjs";
import { ensureDir, fileExists } from "./lib/fs-utils.mjs";
import { Logger } from "./lib/logger.mjs";
import { LegoManager } from "./lib/lego-manager.mjs";
import { commonProviderCatalog, findProviderTemplate } from "./lib/provider-catalog.mjs";
import { exportsRoot, getEnvironmentPaths, logsRoot, storageRoot } from "./lib/paths.mjs";
import {
  normalizeDomain,
  normalizeDomainList,
  normalizeNameserverList,
  normalizeTextList,
  requireNonEmptyString
} from "./lib/validators.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.join(__dirname, "public");
export const app = express();
const logger = new Logger("server");
const configStore = new ConfigStore();
const certificateStore = new CertificateStore();
const legoManager = new LegoManager(logger);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 512 * 1024 * 1024 } });

app.use(express.json({ limit: "1mb" }));
app.use(express.static(publicRoot));

function resolveAbsolutePath(value) {
  return value ? path.resolve(String(value)) : value;
}

function isWindowsDesktop() {
  return process.platform === "win32";
}

function applyRuntimeSettings(settings = {}) {
  const envLegoBinaryPath = process.env.ELEC_LEGO_BINARY_PATH?.trim() || "";
  return {
    ...settings,
    legoBinaryPath: String(settings.legoBinaryPath || "").trim() || envLegoBinaryPath,
    autoOpenBrowser: process.env.ELEC_AUTO_OPEN
      ? process.env.ELEC_AUTO_OPEN !== "false"
      : settings.autoOpenBrowser
  };
}

function applyRuntimeConfig(config) {
  return {
    ...config,
    settings: applyRuntimeSettings(config.settings)
  };
}

function sanitizeProfileForUi(profile) {
  const template = findProviderTemplate(profile.providerCode);
  const hasAdvancedDnsSettings = Boolean(
    profile.options?.propagationTimeout ||
    profile.options?.pollingInterval ||
    profile.options?.ttl ||
    (profile.options?.nameservers?.length ?? 0) > 0
  );

  return {
    ...profile,
    name: profile.label,
    domain: profile.rootDomain,
    credentialFields: template?.fields ?? [],
    providerName: template?.name ?? profile.providerCode,
    providerSummary: template?.plainEnglish ?? template?.notes ?? "",
    hasStoredCredentials: Boolean((template?.fields?.length ?? 0) > 0 || profile.providerCode === "manual"),
    hasAdvancedDnsSettings
  };
}

function normalizeAcmeServer(value) {
  return value === "staging" ? "staging" : "production";
}

function withSettingsAliases(settings) {
  return {
    ...settings,
    email: settings.accountEmail,
    directory: settings.acmeServer,
    provider: settings.defaultProvider || "cloudflare"
  };
}

function timeStampTag() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function normalizeZipEntryName(value) {
  return String(value).replace(/\\/g, "/").replace(/^\/+/, "");
}

function escapePowerShellSingleQuoted(value) {
  return String(value).replace(/'/g, "''");
}

function runPowerShell(script) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "powershell",
      ["-NoProfile", "-STA", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
      {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"]
      }
    );

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `PowerShell exited with code ${code}`));
        return;
      }

      resolve(stdout.trim());
    });
  });
}

async function pickFolderDialog(initialPath = "") {
  if (!isWindowsDesktop()) {
    throw new Error("Folder picker is only available in the Windows desktop app.");
  }

  const escapedInitialPath = escapePowerShellSingleQuoted(initialPath);
  const script = [
    "Add-Type -AssemblyName System.Windows.Forms",
    "$dialog = New-Object System.Windows.Forms.FolderBrowserDialog",
    "$dialog.Description = 'Select an ELEC exports folder'",
    "$dialog.ShowNewFolderButton = $true",
    `if ('${escapedInitialPath}' -and (Test-Path '${escapedInitialPath}')) { $dialog.SelectedPath = '${escapedInitialPath}' }`,
    "$result = $dialog.ShowDialog()",
    "if ($result -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dialog.SelectedPath }"
  ].join("\n");

  const selectedPath = await runPowerShell(script);
  return selectedPath || null;
}

function spawnDetached(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      windowsHide: true,
      detached: true,
      stdio: "ignore",
      ...options
    });

    let settled = false;
    child.once("spawn", () => {
      settled = true;
      child.unref();
      resolve();
    });
    child.once("error", (error) => {
      if (!settled) {
        reject(error);
      }
    });
  });
}

async function openFolderInExplorer(folderPath) {
  if (!isWindowsDesktop()) {
    throw new Error("Open Export Folder is only available in the Windows desktop app.");
  }

  const resolved = resolveAbsolutePath(folderPath);
  if (!(await fileExists(resolved))) {
    throw new Error("The export folder does not exist on disk.");
  }

  const escapedPath = escapePowerShellSingleQuoted(resolved);
  const launchers = [
    () => runPowerShell([
      `$target = '${escapedPath}'`,
      "if (-not (Test-Path -LiteralPath $target)) { throw 'The export folder does not exist on disk.' }",
      "Invoke-Item -LiteralPath $target | Out-Null"
    ].join("\n")),
    () => spawnDetached("explorer.exe", [resolved], { windowsHide: false }),
    () => spawnDetached("cmd.exe", ["/c", "start", "", resolved])
  ];

  let lastError = null;
  for (const launch of launchers) {
    try {
      await launch();
      return resolved;
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error("Unable to open the export folder in Explorer.");
}

function formatCertificateIssuer(value) {
  return String(value || "").replace(/\n/g, ", ");
}

function extractCommonName(subject) {
  const line = String(subject || "")
    .split(/\r?\n/)
    .find((entry) => entry.startsWith("CN="));
  return line ? line.slice(3) : undefined;
}

async function readCertificateFacts(outputFiles = {}) {
  const source = outputFiles.crt || outputFiles.pem;
  if (!source || !(await fileExists(source))) {
    return {};
  }

  const pem = await fsAsync.readFile(source, "utf8");
  const cert = new X509Certificate(pem);
  return {
    expiresAt: new Date(cert.validTo).toISOString(),
    validFrom: new Date(cert.validFrom).toISOString(),
    issuer: formatCertificateIssuer(cert.issuer),
    commonName: extractCommonName(cert.subject)
  };
}

async function hydrateCertificateEntry(entry) {
  const outputFiles = Object.fromEntries(
    Object.entries(entry.outputFiles ?? {}).map(([key, value]) => [key, resolveAbsolutePath(value)])
  );
  const exportDirectory = resolveAbsolutePath(entry.exportDirectory);
  const needsFacts = !entry.expiresAt || !entry.issuer || !entry.commonName;
  const facts = needsFacts ? await readCertificateFacts(outputFiles) : {};

  return {
    ...entry,
    exportDirectory,
    outputFiles,
    expiresAt: entry.expiresAt || facts.expiresAt || null,
    validFrom: entry.validFrom || facts.validFrom || null,
    issuer: entry.issuer || facts.issuer || "Let's Encrypt",
    commonName: entry.commonName || facts.commonName || entry.primaryDomain || null
  };
}

async function listHydratedCertificates() {
  const current = await certificateStore.list();
  return Promise.all(current.map((entry) => hydrateCertificateEntry(entry)));
}

async function copyOutputFiles(outputFiles, baseDirectory, primaryDomain) {
  const absoluteBaseDirectory = resolveAbsolutePath(baseDirectory || exportsRoot);
  const safePrimary = primaryDomain.replace(/[^a-zA-Z0-9.*_-]+/g, "-").replaceAll("*", "wildcard");
  const targetDirectory = path.join(absoluteBaseDirectory, `${safePrimary}-${Date.now()}`);
  await ensureDir(targetDirectory);

  const copiedFiles = {};
  for (const [extension, sourceFile] of Object.entries(outputFiles)) {
    if (!(await fileExists(sourceFile))) {
      continue;
    }

    const targetFile = path.join(targetDirectory, path.basename(sourceFile));
    await fsAsync.copyFile(sourceFile, targetFile);
    copiedFiles[extension] = targetFile;
  }

  return {
    targetDirectory,
    copiedFiles
  };
}

function buildHostsPreview(body) {
  const ipAddress = String(body.ipAddress || body.targetIp || "192.168.1.1").trim();
  const domainInputs = [
    ...(Array.isArray(body.domains) ? body.domains : []),
    ...normalizeTextList(body.domain),
    ...normalizeTextList(body.host)
  ].filter(Boolean);

  const domains = normalizeDomainList(domainInputs);
  const content = domains.map((domain) => `${ipAddress} ${domain}`).join("\r\n");
  return {
    ipAddress,
    domains,
    content,
    note: "This does not affect Let's Encrypt validation. It is only a local hosts or DNS helper for your LAN."
  };
}

async function createBackupArchive() {
  await ensureDir(storageRoot);
  const zip = new AdmZip();
  if (await fileExists(storageRoot)) {
    zip.addLocalFolder(storageRoot, "elec-data");
  }

  return {
    buffer: zip.toBuffer(),
    filename: `elec-backup-${timeStampTag()}.zip`
  };
}

async function restoreBackupArchive(buffer) {
  const zip = new AdmZip(buffer);
  const entries = zip.getEntries().filter((entry) => normalizeZipEntryName(entry.entryName).startsWith("elec-data/"));

  if (entries.length === 0) {
    throw new Error("Backup file does not contain an ELEC data bundle.");
  }

  await fsAsync.rm(storageRoot, { recursive: true, force: true });
  await ensureDir(storageRoot);

  for (const entry of entries) {
    const normalizedEntryName = normalizeZipEntryName(entry.entryName);
    const relativePath = normalizedEntryName.slice("elec-data/".length);
    if (!relativePath) {
      continue;
    }

    if (relativePath.includes("..") || path.isAbsolute(relativePath)) {
      throw new Error("Backup file contains an unsafe path.");
    }

    const targetPath = path.join(storageRoot, relativePath);
    if (entry.isDirectory) {
      await ensureDir(targetPath);
      continue;
    }

    await ensureDir(path.dirname(targetPath));
    await fsAsync.writeFile(targetPath, entry.getData());
  }
}

function writeStreamEvent(res, event) {
  res.write(`${JSON.stringify({ ts: new Date().toISOString(), ...event })}\n`);
}

function beginStream(res) {
  res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
}

async function withStreamResponse(res, runner) {
  beginStream(res);
  try {
    await runner({
      send: (event) => writeStreamEvent(res, event)
    });
  } catch (error) {
    writeStreamEvent(res, { type: "error", message: error.message || "Unexpected error" });
  } finally {
    res.end();
  }
}

async function bootstrapPayload() {
  const config = applyRuntimeConfig(await configStore.load());
  const certificates = await listHydratedCertificates();
  const logs = await logger.recent(80);
  let legoVersion = "Not installed yet";

  try {
    legoVersion = await legoManager.getVersion(config.settings.legoBinaryPath);
  } catch {
    // Defer installation or version reporting when external process execution is unavailable.
  }

  return {
    appName: "ELEC",
    version: "1.0.0",
    environment: {
      ...getEnvironmentPaths(),
      platform: process.platform,
      desktopShellAvailable: isWindowsDesktop()
    },
    settings: withSettingsAliases(config.settings),
    profiles: config.profiles.map(sanitizeProfileForUi),
    certificates,
    logs,
    providerCatalog: commonProviderCatalog,
    defaults: defaultConfig.settings,
    diagnostics: {
      legoVersion
    }
  };
}

async function runCertificateRequest(body, forceRenew = false, hooks = {}) {
  const config = applyRuntimeConfig(await configStore.load());
  if (!config.settings.accountEmail) {
    throw new Error("Set the ACME account email in Settings before issuing certificates.");
  }

  let profile = null;
  if (body.profileId) {
    profile = await configStore.getProfileWithSecrets(body.profileId);
  }

  if (!profile) {
    throw new Error("Select a saved domain profile before issuing a certificate.");
  }

  const domains = normalizeDomainList(body.domains);
  const logs = [];
  hooks.onStatus?.({ message: `Preparing ${forceRenew ? "renewal" : "issuance"} for ${domains.join(", ")}` });

  const runResult = await legoManager.runWorkflow({
    config,
    profile,
    domains,
    keyType: body.keyType || config.settings.defaultKeyType,
    generatePfx: Boolean(body.generatePfx),
    pfxPassword: body.pfxPassword,
    pfxFormat: body.pfxFormat,
    generatePem: body.generatePem !== false,
    preferredChain: body.preferredChain,
    forceRenew,
    onLog: (entry) => {
      const lines = String(entry.message)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((message) => ({
          ts: new Date().toISOString(),
          stream: entry.stream,
          message
        }));
      logs.push(...lines);
      lines.forEach((line) => hooks.onLog?.(line));
    }
  });

  hooks.onStatus?.({ message: `Packaging exports for ${domains[0]}` });

  const exportBase = resolveAbsolutePath(config.settings.exportsDirectory || exportsRoot);
  await ensureDir(exportBase);
  const { targetDirectory, copiedFiles } = await copyOutputFiles(runResult.outputFiles, exportBase, domains[0]);
  const facts = await readCertificateFacts(copiedFiles);

  const savedEntry = await certificateStore.save({
    id: body.id,
    profileId: profile.id,
    profileLabel: profile.label,
    rootDomain: profile.rootDomain,
    providerCode: profile.providerCode,
    primaryDomain: domains[0],
    commonName: facts.commonName || domains[0],
    domains,
    exportDirectory: targetDirectory,
    outputFiles: copiedFiles,
    metadata: runResult.metadata,
    issuer: facts.issuer || runResult.metadata.issuer || "Let's Encrypt",
    expiresAt: facts.expiresAt || runResult.metadata.notAfter || runResult.metadata.not_after || null,
    validFrom: facts.validFrom || null,
    status: forceRenew ? "renewed" : "issued",
    pem: copiedFiles.pem ? await fsAsync.readFile(copiedFiles.pem, "utf8") : undefined
  });

  const certificateEntry = await hydrateCertificateEntry(savedEntry);

  await logger.info(forceRenew ? "Renewed certificate" : "Issued certificate", {
    certificateId: certificateEntry.id,
    primaryDomain: certificateEntry.primaryDomain
  });

  return {
    certificate: certificateEntry,
    logs
  };
}

function buildRenewPayload(certificate, requestBody = {}) {
  return {
    id: certificate.id,
    profileId: certificate.profileId,
    domains: certificate.domains,
    keyType: requestBody.keyType || certificate.metadata?.keyType || undefined,
    generatePfx: requestBody.generatePfx ?? Boolean(certificate.outputFiles?.pfx),
    generatePem: requestBody.generatePem ?? true,
    pfxPassword: requestBody.pfxPassword,
    pfxFormat: requestBody.pfxFormat
  };
}

app.get("/api/health", async (_req, res) => {
  res.json({ ok: true, ts: new Date().toISOString() });
});

app.get("/api/bootstrap", async (_req, res, next) => {
  try {
    res.json(await bootstrapPayload());
  } catch (error) {
    next(error);
  }
});

app.get("/api/providers/:code/help", async (req, res, next) => {
  try {
    const config = applyRuntimeConfig(await configStore.load());
    const help = await legoManager.getDnsHelp(req.params.code, config.settings.legoBinaryPath);
    res.json({ help });
  } catch (error) {
    next(error);
  }
});

app.post("/api/system/pick-folder", async (req, res, next) => {
  try {
    const selectedPath = await pickFolderDialog(req.body?.initialPath || exportsRoot);
    res.json({ path: selectedPath, cancelled: !selectedPath });
  } catch (error) {
    next(error);
  }
});

app.post("/api/system/open-folder", async (req, res, next) => {
  try {
    const openedPath = await openFolderInExplorer(requireNonEmptyString(req.body?.path, "Folder path"));
    res.json({ ok: true, path: openedPath });
  } catch (error) {
    next(error);
  }
});

app.get("/api/backup/download", async (_req, res, next) => {
  try {
    const backup = await createBackupArchive();
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename=\"${backup.filename}\"`);
    res.send(backup.buffer);
  } catch (error) {
    next(error);
  }
});

app.post("/api/backup/restore", upload.single("backup"), async (req, res, next) => {
  try {
    if (!req.file?.buffer) {
      throw new Error("Choose a backup ZIP file first.");
    }

    await restoreBackupArchive(req.file.buffer);
    await logger.info("Restored backup archive", { filename: req.file.originalname });
    res.json({ ok: true, message: "Backup restored successfully." });
  } catch (error) {
    next(error);
  }
});

app.post("/api/settings", async (req, res, next) => {
  try {
    const accountEmail = requireNonEmptyString(req.body.accountEmail || req.body.email, "Account email");
    const nextExportsDirectory = resolveAbsolutePath(req.body.exportsDirectory || defaultConfig.settings.exportsDirectory);
    await ensureDir(nextExportsDirectory);

    const nextConfig = await configStore.saveSettings({
      accountEmail,
      acmeServer: normalizeAcmeServer(req.body.acmeServer || req.body.directory),
      defaultKeyType: req.body.defaultKeyType || req.body.keyType || defaultConfig.settings.defaultKeyType,
      defaultPreferredChain: req.body.defaultPreferredChain || "",
      legoBinaryPath: req.body.legoBinaryPath || "",
      exportsDirectory: nextExportsDirectory,
      autoOpenBrowser: req.body.autoOpenBrowser !== false,
      userAgent: req.body.userAgent || defaultConfig.settings.userAgent,
      defaultProvider: req.body.defaultProvider || req.body.provider || "cloudflare"
    });

    await logger.info("Updated settings");
    res.json({ settings: withSettingsAliases(applyRuntimeSettings(nextConfig.settings)) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/profiles", async (req, res, next) => {
  try {
    const providerCode = requireNonEmptyString(req.body.providerCode || req.body.provider || "cloudflare", "Provider code");
    const credentialPayload = req.body.credentials && typeof req.body.credentials === "object"
      ? req.body.credentials
      : {};
    const profile = await configStore.upsertProfile({
      id: req.body.id,
      label: requireNonEmptyString(req.body.label || req.body.name, "Profile label"),
      rootDomain: normalizeDomain(req.body.rootDomain || req.body.domain, "Root domain"),
      providerCode,
      credentials: credentialPayload,
      options: {
        propagationTimeout: req.body.options?.propagationTimeout || req.body.propagationTimeout || req.body.propagationDelay || "",
        pollingInterval: req.body.options?.pollingInterval || req.body.pollingInterval || "",
        ttl: req.body.options?.ttl || req.body.ttl || "",
        nameservers: normalizeNameserverList(req.body.options?.nameservers || req.body.nameservers || [])
      }
    });

    await logger.info("Saved profile", { profileId: profile.id, providerCode: profile.providerCode });
    res.json({ profile: sanitizeProfileForUi(profile) });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/profiles/:id", async (req, res, next) => {
  try {
    await configStore.deleteProfile(req.params.id);
    await logger.info("Deleted profile", { profileId: req.params.id });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.get("/api/certificates", async (_req, res, next) => {
  try {
    res.json({ certificates: await listHydratedCertificates() });
  } catch (error) {
    next(error);
  }
});

app.post("/api/certificates/issue", async (req, res, next) => {
  try {
    res.json(await runCertificateRequest(req.body, req.body.mode === "renew" || Boolean(req.body.forceRenew)));
  } catch (error) {
    next(error);
  }
});

app.post("/api/certificates/issue-stream", async (req, res) => {
  await withStreamResponse(res, async ({ send }) => {
    send({ type: "status", message: "Starting certificate workflow..." });
    const result = await runCertificateRequest(req.body, req.body.mode === "renew" || Boolean(req.body.forceRenew), {
      onStatus: (entry) => send({ type: "status", ...entry }),
      onLog: (entry) => send({ type: "log", entry })
    });
    send({ type: "result", result });
    send({ type: "complete", message: "Certificate workflow complete." });
  });
});

app.post("/api/certificates/renew", async (req, res, next) => {
  try {
    let payload = req.body;
    if (req.body.certificateId) {
      const certificate = await certificateStore.findById(req.body.certificateId);
      if (!certificate) {
        throw new Error("Certificate record not found.");
      }

      payload = buildRenewPayload(certificate, req.body);
    }

    res.json(await runCertificateRequest(payload, true));
  } catch (error) {
    next(error);
  }
});

app.post("/api/certificates/renew-stream", async (req, res) => {
  await withStreamResponse(res, async ({ send }) => {
    let payload = req.body;
    if (req.body.certificateId) {
      const certificate = await certificateStore.findById(req.body.certificateId);
      if (!certificate) {
        throw new Error("Certificate record not found.");
      }

      payload = buildRenewPayload(certificate, req.body);
      send({ type: "status", message: `Renewing ${certificate.commonName || certificate.primaryDomain}` });
    }

    const result = await runCertificateRequest(payload, true, {
      onStatus: (entry) => send({ type: "status", ...entry }),
      onLog: (entry) => send({ type: "log", entry })
    });
    send({ type: "result", result });
    send({ type: "complete", message: "Renewal complete." });
  });
});

app.post("/api/certificates/renew-all-stream", async (_req, res) => {
  await withStreamResponse(res, async ({ send }) => {
    const certificates = await certificateStore.list();
    if (certificates.length === 0) {
      throw new Error("There are no certificates to renew.");
    }

    const results = [];
    for (let index = 0; index < certificates.length; index += 1) {
      const certificate = certificates[index];
      send({
        type: "status",
        message: `Renewing ${certificate.commonName || certificate.primaryDomain || certificate.id} (${index + 1}/${certificates.length})`
      });

      const result = await runCertificateRequest(buildRenewPayload(certificate), true, {
        onStatus: (entry) => send({ type: "status", ...entry }),
        onLog: (entry) => send({ type: "log", entry })
      });
      results.push(result.certificate);
      send({ type: "result", result: { certificate: result.certificate } });
    }

    send({ type: "summary", count: results.length });
    send({ type: "complete", message: `Renewed ${results.length} certificate${results.length === 1 ? "" : "s"}.` });
  });
});

app.post("/api/hosts/preview", async (req, res, next) => {
  try {
    res.json(buildHostsPreview(req.body));
  } catch (error) {
    next(error);
  }
});

app.get("/api/logs/recent", async (_req, res, next) => {
  try {
    res.json({ logs: await logger.recent(200) });
  } catch (error) {
    next(error);
  }
});

app.use((_req, res) => {
  res.sendFile(path.join(publicRoot, "index.html"));
});

app.use((error, _req, res, _next) => {
  logger.error(error.message, { stack: error.stack }).catch(() => {});
  res.status(500).json({
    error: error.message || "An unexpected error occurred."
  });
});

async function openBrowser(url) {
  if (!isWindowsDesktop()) {
    return;
  }

  await new Promise((resolve) => {
    const child = spawn("powershell", ["-NoProfile", "-Command", `Start-Process '${url}'`], {
      windowsHide: true,
      stdio: "ignore"
    });

    child.on("error", () => resolve());
    child.on("close", () => resolve());
  });
}

export async function startServer(options = {}) {
  await ensureDir(storageRoot);
  await ensureDir(logsRoot);
  await ensureDir(exportsRoot);

  const port = Number(options.port || process.env.ELEC_PORT || 3210);
  const host = options.host || process.env.ELEC_HOST || "127.0.0.1";
  const openBrowserOnStart = options.openBrowserOnStart ?? (process.env.ELEC_AUTO_OPEN === "false" ? false : undefined);

  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, async () => {
      try {
        const url = `http://${host}:${port}`;
        await logger.info("Server started", { url });
        const config = applyRuntimeConfig(await configStore.load());
        const shouldOpenBrowser = openBrowserOnStart ?? config.settings.autoOpenBrowser;
        if (shouldOpenBrowser) {
          await openBrowser(url);
        }
        console.log(`ELEC ready on ${url}`);
        resolve(server);
      } catch (error) {
        reject(error);
      }
    });

    server.on("error", async (error) => {
      await logger.error("Server failed to start", { message: error.message });
      reject(error);
    });
  });
}

const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  startServer().catch(async (error) => {
    await logger.error("Fatal startup error", { message: error.message, stack: error.stack });
    console.error(error);
    process.exitCode = 1;
  });
}





