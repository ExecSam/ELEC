const path = require("node:path");

const workspaceRoot = process.cwd();
const defaultStorageRoot = path.join(workspaceRoot, ".elec-data");
const defaultLocalStorageRoot = path.join(defaultStorageRoot, "local");

const APP_NAME = "ELEC";
const storageRoot = process.env.ELEC_STORAGE_ROOT?.trim() || defaultStorageRoot;
const localStorageRoot = process.env.ELEC_LOCAL_STORAGE_ROOT?.trim() || defaultLocalStorageRoot;
const secretsFile = path.join(storageRoot, "secrets.json");
const encryptionKeyFile = path.join(localStorageRoot, "secretbox.key");
const configFile = path.join(storageRoot, "config.json");
const certificatesIndexFile = path.join(storageRoot, "certificates.json");
const logsRoot = path.join(storageRoot, "logs");
const exportsRoot = path.join(storageRoot, "exports");
const legoRoot = path.join(storageRoot, "lego");
const legoAccountRoot = path.join(legoRoot, "data");
const binaryRoot = path.join(localStorageRoot, "bin");
const tempRoot = path.join(localStorageRoot, "temp");
const legoBinaryPath = path.join(binaryRoot, "lego.exe");

function getEnvironmentPaths() {
  return {
    workspaceRoot,
    storageRoot,
    localStorageRoot,
    exportsRoot,
    legoRoot,
    binaryRoot,
    tempRoot,
    encryptionKeyFile
  };
}

module.exports = { APP_NAME, storageRoot, localStorageRoot, secretsFile, encryptionKeyFile, configFile, certificatesIndexFile, logsRoot, exportsRoot, legoRoot, legoAccountRoot, binaryRoot, tempRoot, legoBinaryPath, getEnvironmentPaths };
