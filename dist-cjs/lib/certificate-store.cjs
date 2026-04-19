const crypto = require("node:crypto");

const { certificatesIndexFile } = require("./paths.cjs");
const { readJson, writeJson } = require("./fs-utils.cjs");

class CertificateStore {
  async list() {
    return readJson(certificatesIndexFile, []);
  }

  async save(entry) {
    const current = await this.list();
    const nextEntry = {
      id: entry.id || crypto.randomUUID(),
      createdAt: entry.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...entry
    };

    const index = current.findIndex((item) => item.id === nextEntry.id);
    if (index >= 0) {
      current[index] = nextEntry;
    } else {
      current.unshift(nextEntry);
    }

    await writeJson(certificatesIndexFile, current);
    return nextEntry;
  }

  async findById(id) {
    const current = await this.list();
    return current.find((entry) => entry.id === id) ?? null;
  }
}

module.exports = { CertificateStore };
