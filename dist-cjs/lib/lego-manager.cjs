const AdmZip = require("adm-zip");
const fs = require("node:fs/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");

const { ensureDir, fileExists, safeUnlink } = require("./fs-utils.cjs");
const { binaryRoot, legoAccountRoot, legoBinaryPath, tempRoot } = require("./paths.cjs");

function mapArchitecture() {
  if (process.arch === "arm64") {
    return "arm64";
  }

  return "amd64";
}

function normalizeServer(server) {
  return server === "staging"
    ? "https://acme-staging-v02.api.letsencrypt.org/directory"
    : "https://acme-v02.api.letsencrypt.org/directory";
}

function primaryDomainToFileStem(primaryDomain) {
  return primaryDomain.startsWith("*.") ? `_.${primaryDomain.slice(2)}` : primaryDomain;
}

function spawnProcess(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      windowsHide: true,
      ...options
    });

    let stdout = "";
    let stderr = "";

    child.stdout?.on("data", (chunk) => {
      const text = chunk.toString();
      stdout += text;
      options.onLine?.(text, "stdout");
    });

    child.stderr?.on("data", (chunk) => {
      const text = chunk.toString();
      stderr += text;
      options.onLine?.(text, "stderr");
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || stdout.trim() || `${command} exited with code ${code}`));
        return;
      }

      resolve({ stdout, stderr });
    });
  });
}

class LegoManager {
  constructor(logger) {
    this.logger = logger;
  }

  async ensureBinary(customBinaryPath = "") {
    const resolvedPath = customBinaryPath?.trim() ? customBinaryPath.trim() : legoBinaryPath;
    if (await fileExists(resolvedPath)) {
      return resolvedPath;
    }

    await ensureDir(binaryRoot);
    await ensureDir(tempRoot);

    const release = await fetch("https://api.github.com/repos/go-acme/lego/releases/latest", {
      headers: {
        "User-Agent": "ELEC/1.0",
        Accept: "application/vnd.github+json"
      }
    });

    if (!release.ok) {
      throw new Error(`Unable to fetch lego release metadata: ${release.status}`);
    }

    const releaseJson = await release.json();
    const arch = mapArchitecture();
    const assetPattern = new RegExp(`lego_?v?[^\"]*_windows_${arch}\\.zip$`, "i");
    const asset = releaseJson.assets?.find((item) => assetPattern.test(item.name));

    if (!asset) {
      throw new Error(`No Windows ${arch} lego asset found in the latest release.`);
    }

    const zipFile = path.join(tempRoot, asset.name);
    const extractRoot = path.join(tempRoot, `lego-${Date.now()}`);
    await ensureDir(extractRoot);

    const zipResponse = await fetch(asset.browser_download_url, {
      headers: {
        "User-Agent": "ELEC/1.0",
        Accept: "application/octet-stream"
      }
    });

    if (!zipResponse.ok) {
      throw new Error(`Unable to download lego archive: ${zipResponse.status}`);
    }

    const arrayBuffer = await zipResponse.arrayBuffer();
    await fs.writeFile(zipFile, Buffer.from(arrayBuffer));

    const zip = new AdmZip(zipFile);
    zip.extractAllTo(extractRoot, true);

    const downloadedBinary = path.join(extractRoot, "lego.exe");
    if (!(await fileExists(downloadedBinary))) {
      throw new Error("lego.exe was not found after extracting the release archive.");
    }

    await fs.copyFile(downloadedBinary, resolvedPath);
    await safeUnlink(zipFile);
    await fs.rm(extractRoot, { recursive: true, force: true });
    await this.logger.info("Downloaded lego binary", { path: resolvedPath, version: releaseJson.tag_name });
    return resolvedPath;
  }

  async getVersion(customBinaryPath = "") {
    const binary = await this.ensureBinary(customBinaryPath);
    const result = await spawnProcess(binary, ["--version"]);
    return result.stdout.trim();
  }

  async getDnsHelp(providerCode, customBinaryPath = "") {
    const binary = await this.ensureBinary(customBinaryPath);
    const result = await spawnProcess(binary, ["dnshelp", "-c", providerCode]);
    return result.stdout.trim();
  }

  buildCommonArgs(request, config) {
    const args = [
      "--accept-tos",
      "--email",
      config.settings.accountEmail,
      "--server",
      normalizeServer(config.settings.acmeServer),
      "--path",
      legoAccountRoot,
      "--dns",
      request.profile.providerCode,
      "--key-type",
      request.keyType || config.settings.defaultKeyType
    ];

    if (config.settings.userAgent) {
      args.push("--user-agent", config.settings.userAgent);
    }

    if (request.preferredChain || config.settings.defaultPreferredChain) {
      args.push("--preferred-chain", request.preferredChain || config.settings.defaultPreferredChain);
    }

    for (const resolver of request.profile.options.nameservers ?? []) {
      args.push("--dns.resolvers", resolver);
    }

    for (const domain of request.domains) {
      args.push("--domains", domain);
    }

    if (request.generatePem) {
      args.push("--pem");
    }

    if (request.generatePfx) {
      args.push("--pfx");
      args.push("--pfx.pass", request.pfxPassword || "changeit");
      if (request.pfxFormat) {
        args.push("--pfx.format", request.pfxFormat);
      }
    }

    return args;
  }

  buildProviderEnvironment(profile) {
    const env = {};
    for (const [key, value] of Object.entries(profile.credentials ?? {})) {
      if (value) {
        env[key] = value;
      }
    }

    const prefix = profile.providerCode.toUpperCase();
    if (profile.options?.propagationTimeout) {
      env[`${prefix}_PROPAGATION_TIMEOUT`] = String(profile.options.propagationTimeout);
    }

    if (profile.options?.pollingInterval) {
      env[`${prefix}_POLLING_INTERVAL`] = String(profile.options.pollingInterval);
    }

    if (profile.options?.ttl) {
      env[`${prefix}_TTL`] = String(profile.options.ttl);
    }

    return env;
  }

  async runWorkflow({
    config,
    profile,
    domains,
    keyType,
    generatePfx,
    pfxPassword,
    pfxFormat,
    generatePem,
    preferredChain,
    forceRenew,
    onLog
  }) {
    const binary = await this.ensureBinary(config.settings.legoBinaryPath);
    await ensureDir(legoAccountRoot);

    const commonArgs = this.buildCommonArgs(
      {
        profile,
        domains,
        keyType,
        generatePfx,
        pfxPassword,
        pfxFormat,
        generatePem,
        preferredChain
      },
      config
    );

    const args = forceRenew
      ? [...commonArgs, "renew", "--days", "9999", "--no-random-sleep", "--force-cert-domains"]
      : [...commonArgs, "run"];

    const env = {
      ...process.env,
      ...this.buildProviderEnvironment(profile)
    };

    await this.logger.info("Starting certificate workflow", {
      profileId: profile.id,
      domains,
      forceRenew: Boolean(forceRenew)
    });

    await spawnProcess(binary, args, {
      env,
      cwd: legoAccountRoot,
      onLine: (line, stream) => {
        onLog?.({ stream, message: line });
      }
    });

    const primaryDomain = domains[0];
    const fileStem = primaryDomainToFileStem(primaryDomain);
    const sourceRoot = path.join(legoAccountRoot, "certificates");
    const outputFiles = {};

    for (const extension of ["crt", "issuer.crt", "key", "json", "pem", "pfx"]) {
      const sourceFile = path.join(sourceRoot, `${fileStem}.${extension}`);
      if (await fileExists(sourceFile)) {
        outputFiles[extension] = sourceFile;
      }
    }

    const metadata = outputFiles.json
      ? JSON.parse(await fs.readFile(outputFiles.json, "utf8"))
      : {};

    return {
      outputFiles,
      metadata
    };
  }
}

module.exports = { LegoManager };
