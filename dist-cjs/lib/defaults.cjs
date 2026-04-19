const { exportsRoot } = require("./paths.cjs");

const defaultConfig = {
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

module.exports = { defaultConfig };
