import path from "node:path";

const workspaceRoot = process.cwd();
const defaultStorageRoot = path.join(workspaceRoot, ".elec-data");
const defaultLocalStorageRoot = path.join(defaultStorageRoot, "local");

export const APP_NAME = "ELEC";
export const storageRoot = process.env.ELEC_STORAGE_ROOT?.trim() || defaultStorageRoot;
export const localStorageRoot = process.env.ELEC_LOCAL_STORAGE_ROOT?.trim() || defaultLocalStorageRoot;
export const secretsFile = path.join(storageRoot, "secrets.json");
export const encryptionKeyFile = path.join(localStorageRoot, "secretbox.key");
export const configFile = path.join(storageRoot, "config.json");
export const certificatesIndexFile = path.join(storageRoot, "certificates.json");
export const logsRoot = path.join(storageRoot, "logs");
export const exportsRoot = path.join(storageRoot, "exports");
export const legoRoot = path.join(storageRoot, "lego");
export const legoAccountRoot = path.join(legoRoot, "data");
export const binaryRoot = path.join(localStorageRoot, "bin");
export const tempRoot = path.join(localStorageRoot, "temp");
export const legoBinaryPath = path.join(binaryRoot, "lego.exe");

export function getEnvironmentPaths() {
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
