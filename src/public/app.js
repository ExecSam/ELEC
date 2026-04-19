const state = {
  bootstrap: null,
  settings: null,
  profiles: [],
  certificates: [],
  logs: [],
  hostPreview: "",
  providerCatalog: []
};

const taskState = {
  running: false,
  visible: false,
  progress: 0,
  progressTimer: null
};

const els = {};

const expiryFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short"
});

document.addEventListener("DOMContentLoaded", () => {
  cacheElements();
  bindEvents();
  loadAll();
});

function cacheElements() {
  [
    "refreshBtn",
    "issueQuickBtn",
    "connectionBadge",
    "statusBanner",
    "statsGrid",
    "settingsForm",
    "loadBootstrapBtn",
    "browseExportsBtn",
    "resetExportsBtn",
    "downloadBackupBtn",
    "restoreBackupFile",
    "restoreBackupBtn",
    "profileForm",
    "profileList",
    "providerTemplateHint",
    "issueForm",
    "previewHostsBtn",
    "certificateList",
    "reloadCertificatesBtn",
    "renewAllBtn",
    "logOutput",
    "hostPreviewOutput",
    "taskModal",
    "closeTaskModalBtn",
    "taskTitle",
    "taskStatusText",
    "taskProgressBar",
    "taskLogOutput"
  ].forEach((id) => {
    els[id] = document.getElementById(id);
  });
}

function bindEvents() {
  els.refreshBtn.addEventListener("click", () => loadAll(true));
  els.issueQuickBtn.addEventListener("click", () => document.getElementById("issuePanel").scrollIntoView({ behavior: "smooth", block: "start" }));
  els.loadBootstrapBtn.addEventListener("click", () => loadBootstrap(true));
  els.reloadCertificatesBtn.addEventListener("click", () => loadCertificates(true));
  els.renewAllBtn.addEventListener("click", onRenewAllCertificates);
  els.closeTaskModalBtn.addEventListener("click", hideTaskModal);
  els.browseExportsBtn.addEventListener("click", onBrowseExports);
  els.resetExportsBtn.addEventListener("click", onResetExports);
  els.downloadBackupBtn.addEventListener("click", onDownloadBackup);
  els.restoreBackupBtn.addEventListener("click", onRestoreBackup);
  els.settingsForm.addEventListener("submit", onSettingsSubmit);
  els.profileForm.addEventListener("submit", onProfileSubmit);
  els.profileForm.provider.addEventListener("change", () => onProviderSelectionChange(true));
  els.issueForm.addEventListener("submit", onIssueSubmit);
  els.previewHostsBtn.addEventListener("click", onPreviewHosts);
}

async function loadAll(showToast = false) {
  setConnection("Checking connection", "warn");
  await Promise.allSettled([loadBootstrap(false), loadCertificates(false), loadLogs(false)]);
  renderAll();
  if (showToast) {
    notify("Refreshed dashboard data.", "good");
  }
}

async function loadBootstrap(showToast) {
  try {
    const data = await request("GET", "/api/bootstrap");
    state.bootstrap = data;
    state.settings = data?.settings ?? {};
    state.profiles = normalizeList(data?.profiles);
    state.certificates = normalizeList(data?.certificates ?? state.certificates);
    state.logs = normalizeLogLines(data?.logs ?? state.logs);
    state.providerCatalog = normalizeList(data?.providerCatalog);
    applyEnvironmentCapabilities(data);
    hydrateSettingsForm(state.settings);
    hydrateProviderSelects(state.providerCatalog, state.settings.provider);
    hydrateIssueForm(data);
    renderProfileList();
    renderOverview(data);
    setConnection("Connected", "good");
    if (showToast) {
      notify("Bootstrap loaded.", "good");
    }
    return data;
  } catch (error) {
    setConnection("Offline / API unavailable", "bad");
    notify(error.message, "bad");
    return null;
  }
}

async function loadCertificates(showToast) {
  try {
    const data = await request("GET", "/api/certificates");
    state.certificates = normalizeList(data?.certificates ?? data);
    renderCertificates();
    if (showToast) {
      notify("Certificate library updated.", "good");
    }
    return data;
  } catch (error) {
    state.certificates = [];
    renderCertificates();
    if (showToast) {
      notify(error.message, "bad");
    }
    return null;
  }
}

async function loadLogs(showToast) {
  try {
    const data = await request("GET", "/api/logs/recent");
    state.logs = normalizeLogLines(data);
    renderLogs();
    if (showToast) {
      notify("Diagnostics refreshed.", "good");
    }
    return data;
  } catch (error) {
    els.logOutput.textContent = `Unable to fetch logs.\n${error.message}`;
    if (showToast) {
      notify(error.message, "bad");
    }
    return null;
  }
}

function renderAll() {
  applyEnvironmentCapabilities(state.bootstrap);
  renderOverview(state.bootstrap);
  renderProfileList();
  renderCertificates();
  renderLogs();
  hydrateIssueForm(state.bootstrap);
  els.hostPreviewOutput.textContent = state.hostPreview || "No preview generated yet.";
}

function applyEnvironmentCapabilities(data) {
  const desktopShellAvailable = Boolean(data?.environment?.desktopShellAvailable);
  els.browseExportsBtn.disabled = !desktopShellAvailable;
  els.browseExportsBtn.title = desktopShellAvailable
    ? ""
    : "Folder picker is only available in the Windows desktop app.";
}

function renderOverview(data) {
  const certificates = normalizeList(data?.certificates ?? state.certificates);
  const profiles = normalizeList(data?.profiles ?? state.profiles);
  const logs = normalizeLogLines(data?.logs ?? state.logs);
  const connected = Boolean(data);

  els.statusBanner.className = `banner ${connected ? "good" : "warn"}`;
  els.statusBanner.textContent = connected
    ? "Ready. Save a domain profile with DNS credentials, then issue certificates for any subdomain or wildcard under it."
    : "Bootstrap data is unavailable. Check the local API process.";

  const legoVersion = data?.diagnostics?.legoVersion ?? "Unknown";
  const environment = data?.settings?.directory ?? state.settings?.directory ?? "production";
  const exportsPath = state.settings?.exportsDirectory || data?.settings?.exportsDirectory || "default";

  els.statsGrid.innerHTML = "";
  const stats = [
    ["Profiles", profiles.length],
    ["Certificates", certificates.length],
    ["Recent Logs", logs.length],
    ["lego", legoVersion],
    ["ACME", environment],
    ["Exports", exportsPath]
  ];

  stats.forEach(([label, value]) => {
    const stringValue = String(value);
    const card = document.createElement("div");
    const compact = stringValue.length > 22;
    card.className = "stat";
    card.innerHTML = `
      <div class="stat-label">${escapeHtml(label)}</div>
      <div class="stat-value ${compact ? "compact" : ""}">${formatStatValue(stringValue)}</div>
    `;
    els.statsGrid.appendChild(card);
  });
}

function hydrateProviderSelects(catalog, selectedCode) {
  const select = els.profileForm.provider;
  if (!select) {
    return;
  }

  const effectiveSelection = selectedCode || catalog.find((provider) => provider.recommended)?.code || catalog[0]?.code || "";
  select.innerHTML = "";
  catalog.forEach((provider) => {
    select.appendChild(new Option(provider.name, provider.code));
  });
  select.value = effectiveSelection;
  onProviderSelectionChange(false);
}

function hydrateSettingsForm(settings = {}) {
  const form = els.settingsForm;
  form.email.value = settings.email ?? settings.accountEmail ?? "";
  form.directory.value = settings.directory ?? settings.acmeServer ?? "production";
  form.defaultKeyType.value = settings.defaultKeyType ?? "ec256";
  form.exportsDirectory.value = settings.exportsDirectory ?? "";
  form.legoBinaryPath.value = settings.legoBinaryPath ?? "";
  form.userAgent.value = settings.userAgent ?? "ELEC/1.0";
  form.autoOpenBrowser.checked = settings.autoOpenBrowser !== false;
}

function hydrateIssueForm(data) {
  const form = els.issueForm;
  const profiles = normalizeList(data?.profiles ?? state.profiles);
  const select = form.profileId;
  const current = select.value;
  select.innerHTML = "";
  if (!profiles.length) {
    select.appendChild(new Option("No profiles yet", ""));
  } else {
    profiles.forEach((profile) => {
      select.appendChild(new Option(`${profile.name} (${profile.rootDomain})`, profile.id));
    });
  }
  if (current) {
    select.value = current;
  }
  form.keyType.value = state.settings?.defaultKeyType ?? data?.settings?.defaultKeyType ?? "ec256";
  if (!form.targetIp.value) {
    form.targetIp.value = "192.168.1.1";
  }
}

function renderProfileList() {
  const list = state.profiles || [];
  els.profileList.innerHTML = list.length ? "" : `<div class="card"><div class="card-subtle">No domain profiles yet. Save one with provider credentials and ELEC will reuse it for future certificates.</div></div>`;
  list.forEach((profile) => {
    const chips = [];
    chips.push(profile.providerName ?? profile.providerCode);
    if (profile.hasAdvancedDnsSettings) chips.push("Custom DNS timing");
    if (profile.providerSummary) chips.push(profile.providerSummary);

    const card = document.createElement("article");
    card.className = "card";
    card.innerHTML = `
      <div class="card-top">
        <div>
          <p class="card-title">${escapeHtml(profile.name ?? profile.label ?? "Profile")}</p>
          <div class="card-meta">${escapeHtml(profile.rootDomain)}</div>
        </div>
        <button class="button button-secondary" type="button">Delete</button>
      </div>
      <div class="chip-row">
        ${chips.map((item) => `<span class="chip">${escapeHtml(item)}</span>`).join("")}
      </div>
    `;
    card.querySelector("button").addEventListener("click", async () => deleteProfile(profile.id));
    els.profileList.appendChild(card);
  });
}

function renderCertificates() {
  const list = state.certificates || [];
  els.renewAllBtn.disabled = !list.length;
  els.certificateList.innerHTML = list.length ? "" : `<div class="card"><div class="card-subtle">No certificates returned yet.</div></div>`;
  const desktopShellAvailable = Boolean(state.bootstrap?.environment?.desktopShellAvailable);
  list.forEach((cert) => {
    const domains = normalizeTextList(cert.domains);
    const exportPath = getExportPath(cert);
    const card = document.createElement("article");
    card.className = "card";
    card.innerHTML = `
      <div class="card-top">
        <div>
          <p class="card-title">${escapeHtml(cert.commonName ?? cert.primaryDomain ?? cert.id ?? "Certificate")}</p>
          <div class="card-meta">${escapeHtml(domains.join(", ") || "No domain list returned")}</div>
        </div>
        <span class="badge ${badgeForStatus(cert.status)}">${escapeHtml(String(cert.status ?? "ready"))}</span>
      </div>
      <div class="chip-row">
        <span class="chip">Issuer: ${escapeHtml(cert.issuer ?? "Let's Encrypt")}</span>
        <span class="chip">Expires: ${escapeHtml(formatExpiry(cert.expiresAt))}</span>
        ${exportPath ? `<span class="chip">Export Ready</span>` : ""}
      </div>
      <div class="card-actions">
        <button class="button button-secondary" type="button">Renew</button>
        <button class="button button-secondary" type="button" ${exportPath && desktopShellAvailable ? "" : "disabled"} title="${desktopShellAvailable ? "Open in Explorer" : "Only available in the Windows desktop app."}">Open Export Folder</button>
        <button class="button button-secondary" type="button" ${exportPath ? "" : "disabled"}>Copy Export Path</button>
        <button class="button button-secondary" type="button">Copy PEM</button>
      </div>
    `;
    const buttons = card.querySelectorAll("button");
    buttons[0].addEventListener("click", () => renewCertificate(cert));
    buttons[1].addEventListener("click", () => openExportFolder(cert));
    buttons[2].addEventListener("click", () => copyExportPath(cert));
    buttons[3].addEventListener("click", () => copyText(cert.pem || "PEM export was not generated for this record."));
    els.certificateList.appendChild(card);
  });
}

function renderLogs() {
  els.logOutput.textContent = state.logs.length ? state.logs.join("\n") : "No logs returned.";
}

async function onSettingsSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const payload = {
    email: form.email.value.trim(),
    directory: form.directory.value,
    defaultKeyType: form.defaultKeyType.value,
    exportsDirectory: form.exportsDirectory.value.trim(),
    legoBinaryPath: form.legoBinaryPath.value.trim(),
    userAgent: form.userAgent.value.trim(),
    autoOpenBrowser: form.autoOpenBrowser.checked,
    defaultProvider: els.profileForm.provider.value
  };

  try {
    const data = await request("POST", "/api/settings", payload);
    state.settings = data?.settings ?? payload;
    notify("Settings saved.", "good");
    await loadBootstrap(false);
    renderAll();
  } catch (error) {
    notify(error.message, "bad");
  }
}

async function onBrowseExports() {
  if (!state.bootstrap?.environment?.desktopShellAvailable) {
    notify("Folder picker is only available in the Windows desktop app.", "warn");
    return;
  }

  try {
    const data = await request("POST", "/api/system/pick-folder", {
      initialPath: els.settingsForm.exportsDirectory.value.trim() || state.bootstrap?.environment?.exportsRoot || ""
    });
    if (!data?.cancelled && data?.path) {
      els.settingsForm.exportsDirectory.value = data.path;
      notify("Exports folder selected.", "good");
    }
  } catch (error) {
    notify(`Folder picker failed: ${error.message}`, "warn");
  }
}

function onResetExports() {
  els.settingsForm.exportsDirectory.value = state.bootstrap?.environment?.exportsRoot || "";
  notify("Exports folder reset to ELEC default.", "good");
}

function onDownloadBackup() {
  window.location.href = "/api/backup/download";
}

async function onRestoreBackup() {
  const file = els.restoreBackupFile.files?.[0];
  if (!file) {
    notify("Choose a backup ZIP file first.", "warn");
    return;
  }

  const formData = new FormData();
  formData.append("backup", file);

  try {
    await request("POST", "/api/backup/restore", formData);
    notify("Backup restored. Reloading data...", "good");
    els.restoreBackupFile.value = "";
    state.hostPreview = "";
    await loadAll(false);
  } catch (error) {
    notify(error.message, "bad");
  }
}

async function onProfileSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const payload = {
    name: form.name.value.trim(),
    rootDomain: form.rootDomain.value.trim(),
    provider: form.provider.value,
    propagationTimeout: form.propagationTimeout.value.trim(),
    pollingInterval: form.pollingInterval.value.trim(),
    ttl: form.ttl.value.trim(),
    nameservers: normalizeTextList(form.nameservers.value),
    credentials: parseMaybeJson(form.credentials.value)
  };

  try {
    const result = await request("POST", "/api/profiles", payload);
    const profile = result?.profile ?? result;
    const index = state.profiles.findIndex((entry) => entry.id === profile.id);
    if (index >= 0) {
      state.profiles[index] = profile;
    } else {
      state.profiles.push(profile);
    }
    form.reset();
    hydrateProviderSelects(state.providerCatalog, state.settings?.provider || "cloudflare");
    notify("Profile saved.", "good");
    await loadBootstrap(false);
  } catch (error) {
    notify(error.message, "bad");
  }
}

async function deleteProfile(id) {
  try {
    await request("DELETE", `/api/profiles/${encodeURIComponent(id)}`);
    state.profiles = state.profiles.filter((profile) => String(profile.id) !== String(id));
    renderAll();
    notify("Profile deleted.", "good");
  } catch (error) {
    notify(error.message, "bad");
  }
}

async function onIssueSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const payload = {
    profileId: form.profileId.value || null,
    domains: normalizeTextList(form.domains.value),
    keyType: form.keyType.value,
    mode: form.mode.value,
    generatePem: form.generatePem.checked,
    generatePfx: form.generatePfx.checked,
    pfxPassword: form.pfxPassword.value.trim(),
    pfxFormat: form.pfxFormat.value,
    targetIp: form.targetIp.value.trim()
  };

  try {
    await runTaskStream({
      title: payload.mode === "renew" ? "Renewing certificate" : "Issuing certificate",
      endpoint: "/api/certificates/issue-stream",
      payload,
      successMessage: payload.mode === "renew" ? "Renewal completed." : "Certificate issued.",
      afterComplete: async () => {
        if (!payload.targetIp || !payload.domains.length) {
          return;
        }
        state.hostPreview = formatPreview(await request("POST", "/api/hosts/preview", {
          targetIp: payload.targetIp,
          domains: payload.domains
        }));
        els.hostPreviewOutput.textContent = state.hostPreview;
      }
    });
  } catch (error) {
    notify(error.message, "bad");
  }
}

async function renewCertificate(cert) {
  try {
    await runTaskStream({
      title: `Renewing ${cert.commonName ?? cert.primaryDomain ?? "certificate"}`,
      endpoint: "/api/certificates/renew-stream",
      payload: { certificateId: cert.id },
      successMessage: `Renewal completed for ${cert.commonName ?? cert.primaryDomain}.`
    });
  } catch (error) {
    notify(error.message, "bad");
  }
}

async function onRenewAllCertificates() {
  if (!state.certificates.length) {
    notify("There are no certificates to renew.", "warn");
    return;
  }

  try {
    await runTaskStream({
      title: "Renewing all certificates",
      endpoint: "/api/certificates/renew-all-stream",
      payload: {},
      successMessage: "Renew all completed."
    });
  } catch (error) {
    notify(error.message, "bad");
  }
}

async function onPreviewHosts() {
  const form = els.issueForm;
  const payload = {
    targetIp: form.targetIp.value.trim() || "192.168.1.1",
    domains: normalizeTextList(form.domains.value)
  };
  try {
    const data = await request("POST", "/api/hosts/preview", payload);
    state.hostPreview = formatPreview(data);
    els.hostPreviewOutput.textContent = state.hostPreview;
    notify("Hosts preview generated.", "good");
  } catch (error) {
    notify(error.message, "bad");
    els.hostPreviewOutput.textContent = `Unable to preview hosts.\n${error.message}`;
  }
}

function onProviderSelectionChange(forceTemplate = false) {
  const code = els.profileForm.provider.value;
  const provider = state.providerCatalog.find((entry) => entry.code === code);
  if (!provider) {
    els.providerTemplateHint.textContent = "Pick a DNS provider to load the right setup guidance and credential template.";
    return;
  }

  const credentialsField = els.profileForm.credentials;
  const previousProvider = credentialsField.dataset.providerCode;
  const shouldUpdateTemplate = forceTemplate || !credentialsField.value.trim() || previousProvider !== code;
  if (shouldUpdateTemplate) {
    credentialsField.value = JSON.stringify(createCredentialTemplate(provider), null, 2);
  }
  credentialsField.dataset.providerCode = code;

  const links = [];
  if (provider.tokenUrl) {
    links.push(`<a href="${escapeAttribute(provider.tokenUrl)}" target="_blank" rel="noreferrer">${escapeHtml(provider.tokenLabel || "Open setup guide")}</a>`);
  }
  if (provider.docsUrl) {
    links.push(`<a href="${escapeAttribute(provider.docsUrl)}" target="_blank" rel="noreferrer">Provider docs</a>`);
  }

  els.providerTemplateHint.innerHTML = `
    <div class="provider-card-title">${escapeHtml(provider.name)}</div>
    <div class="provider-card-copy">${escapeHtml(provider.plainEnglish || provider.notes || "")}</div>
    <div class="provider-card-copy">${escapeHtml(provider.notes || "")}</div>
    <div class="provider-links">${links.join("") || '<span class="muted-inline">No direct provider link available for this option.</span>'}</div>
    <div class="provider-card-copy"><strong>Expected keys:</strong> ${escapeHtml(provider.fields?.length ? provider.fields.map((field) => field.name).join(", ") : "No provider-specific credentials required.")}</div>
  `;
}

function createCredentialTemplate(provider) {
  if (!provider?.fields?.length) {
    return {};
  }

  return Object.fromEntries(provider.fields.map((field) => [field.name, suggestCredentialValue(field.name, field.secret)]));
}

function suggestCredentialValue(name, secret) {
  if (name.includes("REGION")) return "us-east-1";
  if (name.includes("HOSTED_ZONE_ID")) return "Z1234567890";
  if (name.includes("PROFILE")) return "default";
  if (name.includes("API_USER")) return "your-account-user";
  if (name.includes("ACCESS_KEY_ID")) return "paste-access-key-id-here";
  if (name.includes("NAMESERVER")) return "dns.example.net";
  return secret ? "paste-value-here" : "paste-value-here";
}

async function runTaskStream({ title, endpoint, payload, successMessage, afterComplete }) {
  showTaskModal(title);
  setTaskStatus("Connecting to ELEC...");
  startTaskProgress();
  taskState.running = true;
  els.closeTaskModalBtn.textContent = "Hide";

  let finalMessage = successMessage || "Task completed.";

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload ?? {})
    });

    if (!response.ok) {
      throw new Error(await parseErrorResponse(response));
    }

    if (!response.body) {
      throw new Error("The browser did not receive a task stream from the local API.");
    }

    let receivedResult = false;
    await consumeNdjsonStream(response.body, (event) => {
      if (!event?.type) {
        return;
      }

      if (event.type === "status") {
        setTaskStatus(event.message || "Working...");
        nudgeTaskProgress(8);
        return;
      }

      if (event.type === "log") {
        const line = formatLogLine(event.entry || event);
        appendTaskLog(line);
        appendRecentLog(line);
        return;
      }

      if (event.type === "result") {
        receivedResult = true;
        const certificate = event.result?.certificate;
        if (certificate) {
          mergeCertificateState(certificate);
          renderCertificates();
        }
        nudgeTaskProgress(14);
        return;
      }

      if (event.type === "summary") {
        finalMessage = event.message || `Processed ${event.count || 0} certificate(s).`;
        setTaskStatus(finalMessage);
        nudgeTaskProgress(8);
        return;
      }

      if (event.type === "complete") {
        finalMessage = event.message || finalMessage;
        setTaskStatus(finalMessage);
        setTaskProgress(100);
        return;
      }

      if (event.type === "error") {
        throw new Error(event.message || "Certificate task failed.");
      }
    });

    if (!receivedResult && finalMessage === successMessage) {
      finalMessage = successMessage || "Task completed.";
    }

    if (typeof afterComplete === "function") {
      await afterComplete();
    }

    await Promise.allSettled([loadBootstrap(false), loadCertificates(false), loadLogs(false)]);
    setTaskStatus(finalMessage);
    setTaskProgress(100);
    notify(finalMessage, "good");
  } catch (error) {
    setTaskStatus(error.message || "Task failed.");
    setTaskProgress(100);
    appendTaskLog(`[error] ${error.message || "Task failed."}`);
    appendRecentLog(`[${new Date().toISOString()}] error: ${error.message || "Task failed."}`);
    throw error;
  } finally {
    taskState.running = false;
    stopTaskProgress();
    els.closeTaskModalBtn.textContent = "Close";
  }
}

async function openExportFolder(cert) {
  if (!state.bootstrap?.environment?.desktopShellAvailable) {
    notify("Open Export Folder is only available in the Windows desktop app.", "warn");
    return;
  }

  const exportPath = getExportPath(cert);
  if (!exportPath) {
    notify("No export folder is recorded for this certificate.", "warn");
    return;
  }

  try {
    await request("POST", "/api/system/open-folder", { path: exportPath });
    notify("Opened export folder in Explorer.", "good");
  } catch (error) {
    notify(error.message, "bad");
  }
}

async function copyExportPath(cert) {
  const exportPath = getExportPath(cert);
  if (!exportPath) {
    notify("No export folder is recorded for this certificate.", "warn");
    return;
  }

  await copyText(exportPath);
}

function showTaskModal(title) {
  taskState.visible = true;
  els.taskTitle.textContent = title;
  els.taskStatusText.textContent = "Preparing task...";
  els.taskLogOutput.textContent = "Waiting for output...";
  els.taskModal.classList.remove("hidden");
  els.taskModal.setAttribute("aria-hidden", "false");
  setTaskProgress(6);
}

function hideTaskModal() {
  taskState.visible = false;
  els.taskModal.classList.add("hidden");
  els.taskModal.setAttribute("aria-hidden", "true");
}

function setTaskStatus(text) {
  els.taskStatusText.textContent = text;
}

function setTaskProgress(value) {
  taskState.progress = Math.max(0, Math.min(100, Number(value) || 0));
  els.taskProgressBar.style.width = `${taskState.progress}%`;
}

function nudgeTaskProgress(amount = 6) {
  if (!taskState.running) {
    return;
  }
  setTaskProgress(Math.min(96, taskState.progress + amount));
}

function startTaskProgress() {
  stopTaskProgress();
  setTaskProgress(6);
  taskState.progressTimer = window.setInterval(() => {
    if (!taskState.running) {
      return;
    }

    const nextValue = taskState.progress < 40
      ? taskState.progress + 4
      : taskState.progress < 72
        ? taskState.progress + 2
        : taskState.progress + 1;
    setTaskProgress(Math.min(92, nextValue));
  }, 420);
}

function stopTaskProgress() {
  if (taskState.progressTimer) {
    window.clearInterval(taskState.progressTimer);
    taskState.progressTimer = null;
  }
}

function appendTaskLog(line) {
  const nextLine = String(line ?? "").trim();
  if (!nextLine) {
    return;
  }

  const current = els.taskLogOutput.textContent.trim();
  els.taskLogOutput.textContent = current === "Waiting for output..."
    ? nextLine
    : `${current}\n${nextLine}`;
  els.taskLogOutput.scrollTop = els.taskLogOutput.scrollHeight;
}

function appendRecentLog(line) {
  state.logs = [...state.logs, String(line)].slice(-200);
  renderLogs();
}

function mergeCertificateState(certificate) {
  if (!certificate?.id) {
    return;
  }

  const index = state.certificates.findIndex((entry) => entry.id === certificate.id);
  if (index >= 0) {
    state.certificates[index] = certificate;
  } else {
    state.certificates.unshift(certificate);
  }
}

function getExportPath(cert) {
  const exportDirectory = String(cert?.exportDirectory || "").trim();
  if (exportDirectory) {
    return exportDirectory;
  }

  const files = cert?.outputFiles ?? {};
  const source = files.crt || files.pem || files.pfx || "";
  return String(source).replace(/[\\/][^\\/]+$/, "");
}

function formatExpiry(expiresAt) {
  if (!expiresAt) {
    return "unknown";
  }

  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) {
    return String(expiresAt);
  }

  const base = expiryFormatter.format(date);
  const dayDelta = Math.ceil((date.getTime() - Date.now()) / 86400000);
  if (dayDelta < 0) {
    return `${base} (expired)`;
  }
  if (dayDelta === 0) {
    return `${base} (today)`;
  }
  if (dayDelta === 1) {
    return `${base} (1 day left)`;
  }
  return `${base} (${dayDelta} days left)`;
}

function normalizeList(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value === "object") {
    for (const key of ["items", "data", "results", "profiles", "certificates", "logs", "providerCatalog"]) {
      if (Array.isArray(value[key])) return value[key];
    }
  }
  return [];
}

function normalizeTextList(value) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value === "string") {
    return value
      .split(/[\n,]/g)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

function normalizeLogLines(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.flatMap((entry) => {
      if (typeof entry === "string") return [entry];
      if (typeof entry === "object") {
        return [formatLogLine(entry)];
      }
      return [String(entry)];
    });
  }
  if (typeof value === "string") return value.split(/\r?\n/).filter(Boolean);
  if (typeof value === "object") return normalizeLogLines(value.logs ?? value.items ?? value.entries ?? value.lines ?? [value]);
  return [String(value)];
}

function formatLogLine(entry) {
  if (typeof entry === "string") {
    return entry;
  }

  const timestamp = entry?.ts ?? "now";
  const stream = entry?.stream ? `${entry.stream}: ` : "";
  return `[${timestamp}] ${stream}${entry?.message ?? JSON.stringify(entry)}`;
}

function formatPreview(value) {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(formatPreview).join("\n");
  return JSON.stringify(value, null, 2);
}

function parseMaybeJson(value) {
  const text = String(value ?? "").trim();
  if (!text) return {};
  return JSON.parse(text);
}

function badgeForStatus(status) {
  const text = String(status).toLowerCase();
  if (["good", "ready", "active", "valid", "issued", "renewed"].some((item) => text.includes(item))) return "badge-good";
  if (["warn", "pending", "queued", "processing", "renew"].some((item) => text.includes(item))) return "badge-warn";
  return "badge-bad";
}

function setConnection(text, tone) {
  els.connectionBadge.className = `badge badge-${tone}`;
  els.connectionBadge.textContent = text;
}

function notify(message, tone = "warn") {
  els.statusBanner.className = `banner ${tone}`;
  els.statusBanner.textContent = message;
}

async function request(method, path, body) {
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  const response = await fetch(path, {
    method,
    headers: body && !isFormData ? { "Content-Type": "application/json" } : undefined,
    body: body ? (isFormData ? body : JSON.stringify(body)) : undefined
  });

  const payload = await parseResponsePayload(response);

  if (!response.ok) {
    const message = typeof payload === "string"
      ? payload || response.statusText
      : payload?.error || payload?.message || response.statusText;
    throw new Error(`${response.status} ${message}`);
  }

  return payload;
}

async function parseResponsePayload(response) {
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return response.json().catch(() => null);
  }
  return response.text().catch(() => "");
}

async function parseErrorResponse(response) {
  const payload = await parseResponsePayload(response);
  if (typeof payload === "string") {
    return `${response.status} ${payload || response.statusText}`;
  }
  return `${response.status} ${payload?.error || payload?.message || response.statusText}`;
}

async function consumeNdjsonStream(stream, onEvent) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });

    let newlineIndex = buffer.indexOf("\n");
    while (newlineIndex >= 0) {
      const rawLine = buffer.slice(0, newlineIndex).trim();
      buffer = buffer.slice(newlineIndex + 1);
      if (rawLine) {
        onEvent(JSON.parse(rawLine));
      }
      newlineIndex = buffer.indexOf("\n");
    }

    if (done) {
      break;
    }
  }

  const lastLine = buffer.trim();
  if (lastLine) {
    onEvent(JSON.parse(lastLine));
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(String(text ?? ""));
    notify("Copied to clipboard.", "good");
  } catch {
    notify("Clipboard access failed.", "warn");
  }
}

function formatStatValue(value) {
  return escapeHtml(String(value))
    .replaceAll("\\", "\\<wbr>")
    .replaceAll("/", "/<wbr>")
    .replaceAll(".", ".<wbr>");
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeAttribute(value) {
  return escapeHtml(value);
}

