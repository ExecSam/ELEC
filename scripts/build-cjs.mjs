import fs from "node:fs/promises";
import path from "node:path";

const repoRoot = process.cwd();
const srcRoot = path.join(repoRoot, "src");
const distRoot = path.join(repoRoot, "dist-cjs");

const files = [
  "src/server.mjs",
  "src/lib/certificate-store.mjs",
  "src/lib/config-store.mjs",
  "src/lib/defaults.mjs",
  "src/lib/fs-utils.mjs",
  "src/lib/lego-manager.mjs",
  "src/lib/logger.mjs",
  "src/lib/paths.mjs",
  "src/lib/provider-catalog.mjs",
  "src/lib/validators.mjs",
  "src/lib/windows-secrets.mjs"
];

function convertSpecifier(specifier) {
  return specifier.endsWith(".mjs") ? specifier.replace(/\.mjs$/, ".cjs") : specifier;
}

function transformImports(content) {
  content = content.replace(/^import\s+([A-Za-z0-9_$]+)\s*,\s*\{\s*([^}]+)\s*\}\s+from\s+["']([^"']+)["'];$/gm, (_match, defaultImport, namedImports, specifier) => {
    return `const ${defaultImport} = require("${convertSpecifier(specifier)}");\nconst { ${namedImports.trim()} } = ${defaultImport};`;
  });

  content = content.replace(/^import\s+\{\s*([^}]+)\s*\}\s+from\s+["']([^"']+)["'];$/gm, (_match, namedImports, specifier) => {
    return `const { ${namedImports.trim()} } = require("${convertSpecifier(specifier)}");`;
  });

  content = content.replace(/^import\s+([A-Za-z0-9_$]+)\s+from\s+["']([^"']+)["'];$/gm, (_match, defaultImport, specifier) => {
    return `const ${defaultImport} = require("${convertSpecifier(specifier)}");`;
  });

  return content;
}

function transformExports(content) {
  const exportNames = [];
  content = content.replace(/^export\s+(async\s+function|function|class|const)\s+([A-Za-z0-9_$]+)/gm, (_match, kind, name) => {
    exportNames.push(name);
    return `${kind} ${name}`;
  });

  return {
    content,
    exportNames: [...new Set(exportNames)]
  };
}

function transformFile(relativePath, content) {
  let next = transformImports(content);

  if (relativePath === "src/server.mjs") {
    next = next.replace(/^const \{ fileURLToPath \} = require\("node:url"\);\r?\n/gm, "");
    next = next.replace(/^const __dirname = path\.dirname\(fileURLToPath\(import\.meta\.url\)\);\r?\n/gm, "");
    next = next.replace(/const isDirectRun = Boolean\(process\.argv\[1\]\) && path\.resolve\(process\.argv\[1\]\) === fileURLToPath\(import\.meta\.url\);/, "const isDirectRun = require.main === module;");
  }

  const { content: withoutExports, exportNames } = transformExports(next);
  return `${withoutExports.trimEnd()}\n\nmodule.exports = { ${exportNames.join(", ")} };\n`;
}

await fs.rm(distRoot, { recursive: true, force: true });
await fs.mkdir(distRoot, { recursive: true });

for (const relativePath of files) {
  const sourcePath = path.join(repoRoot, relativePath);
  const targetPath = path.join(distRoot, relativePath.replace(/^src[\\/]/, "").replace(/\.mjs$/, ".cjs"));
  const raw = (await fs.readFile(sourcePath, "utf8")).replace(/^\uFEFF/, "");
  const transformed = transformFile(relativePath, raw);
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, transformed, "utf8");
}

await fs.cp(path.join(srcRoot, "public"), path.join(distRoot, "public"), { recursive: true });
console.log(`Built CommonJS package files in ${distRoot}`);

