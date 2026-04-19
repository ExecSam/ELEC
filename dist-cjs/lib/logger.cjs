const fs = require("node:fs/promises");
const path = require("node:path");

const { ensureDir, fileExists } = require("./fs-utils.cjs");
const { logsRoot } = require("./paths.cjs");

function timestamp() {
  return new Date().toISOString();
}

class Logger {
  constructor(name = "app") {
    this.name = name;
    this.logFile = path.join(logsRoot, `${name}.log`);
  }

  async log(level, message, details) {
    await ensureDir(logsRoot);
    const payload = {
      ts: timestamp(),
      level,
      name: this.name,
      message,
      details: details ?? null
    };

    await fs.appendFile(this.logFile, `${JSON.stringify(payload)}\n`, "utf8");
  }

  info(message, details) {
    return this.log("info", message, details);
  }

  warn(message, details) {
    return this.log("warn", message, details);
  }

  error(message, details) {
    return this.log("error", message, details);
  }

  async recent(limit = 200) {
    if (!(await fileExists(this.logFile))) {
      return [];
    }

    const raw = await fs.readFile(this.logFile, "utf8");
    return raw
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-limit)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return {
            ts: timestamp(),
            level: "warn",
            name: this.name,
            message: line
          };
        }
      });
  }
}

module.exports = { Logger };
