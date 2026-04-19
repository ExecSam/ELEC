import { exportsRoot } from "./paths.mjs";

export const defaultConfig = {
  settings: {
    accountEmail: "",
    acmeServer: "production",
    defaultKeyType: "ec256",
    defaultPreferredChain: "",
    legoBinaryPath: "",
    exportsDirectory: exportsRoot,
    autoOpenBrowser: true,
    userAgent: "ELEC/1.0"
  },
  profiles: []
};
