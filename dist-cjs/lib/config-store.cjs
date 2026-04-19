const crypto = require("node:crypto");

const { defaultConfig } = require("./defaults.cjs");
const { readJson, writeJson } = require("./fs-utils.cjs");
const { configFile, secretsFile } = require("./paths.cjs");
const { protectSecret, unprotectSecret } = require("./windows-secrets.cjs");

function mergeConfig(savedConfig) {
  return {
    settings: {
      ...defaultConfig.settings,
      ...(savedConfig?.settings ?? {})
    },
    profiles: Array.isArray(savedConfig?.profiles) ? savedConfig.profiles : []
  };
}

class ConfigStore {
  async load() {
    const savedConfig = await readJson(configFile, defaultConfig);
    return mergeConfig(savedConfig);
  }

  async saveConfig(config) {
    const normalized = mergeConfig(config);
    await writeJson(configFile, normalized);
    return normalized;
  }

  async getSecrets() {
    return readJson(secretsFile, {});
  }

  async saveSecretBag(secretBag) {
    await writeJson(secretsFile, secretBag);
  }

  async saveSettings(nextSettings) {
    const current = await this.load();
    current.settings = {
      ...current.settings,
      ...nextSettings
    };

    return this.saveConfig(current);
  }

  async upsertProfile(profileInput) {
    const current = await this.load();
    const id = profileInput.id || crypto.randomUUID();
    const secrets = await this.getSecrets();
    const existingIndex = current.profiles.findIndex((profile) => profile.id === id);
    const existing = existingIndex >= 0 ? current.profiles[existingIndex] : null;

    const nextProfile = {
      id,
      label: profileInput.label,
      rootDomain: profileInput.rootDomain,
      providerCode: profileInput.providerCode,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      options: {
        propagationTimeout: profileInput.options?.propagationTimeout || "",
        pollingInterval: profileInput.options?.pollingInterval || "",
        ttl: profileInput.options?.ttl || "",
        nameservers: Array.isArray(profileInput.options?.nameservers)
          ? profileInput.options.nameservers
          : []
      }
    };

    const profileSecrets = {};
    for (const [key, value] of Object.entries(profileInput.credentials ?? {})) {
      if (value === null || value === undefined || value === "") {
        continue;
      }

      profileSecrets[key] = await protectSecret(String(value));
    }

    if (Object.keys(profileSecrets).length > 0) {
      secrets[id] = {
        ...(secrets[id] ?? {}),
        ...profileSecrets
      };
      await this.saveSecretBag(secrets);
    }

    if (existingIndex >= 0) {
      current.profiles[existingIndex] = nextProfile;
    } else {
      current.profiles.push(nextProfile);
    }

    await this.saveConfig(current);
    return nextProfile;
  }

  async deleteProfile(profileId) {
    const current = await this.load();
    current.profiles = current.profiles.filter((profile) => profile.id !== profileId);
    await this.saveConfig(current);

    const secrets = await this.getSecrets();
    if (secrets[profileId]) {
      delete secrets[profileId];
      await this.saveSecretBag(secrets);
    }
  }

  async getProfileWithSecrets(profileId) {
    const current = await this.load();
    const profile = current.profiles.find((entry) => entry.id === profileId);
    if (!profile) {
      return null;
    }

    const secrets = await this.getSecrets();
    const encryptedBag = secrets[profileId] ?? {};
    const credentials = {};

    for (const [key, encryptedValue] of Object.entries(encryptedBag)) {
      credentials[key] = await unprotectSecret(encryptedValue);
    }

    return {
      ...profile,
      credentials
    };
  }
}

module.exports = { ConfigStore };
