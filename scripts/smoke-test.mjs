import { startServer } from "../src/server.mjs";

const port = Number(process.env.ELEC_PORT || 3212);
const server = await startServer({ port, openBrowserOnStart: false });

try {
  const baseUrl = `http://127.0.0.1:${port}`;
  const healthResponse = await fetch(`${baseUrl}/api/health`);
  if (!healthResponse.ok) {
    throw new Error(`Health check failed with status ${healthResponse.status}`);
  }

  const bootstrapResponse = await fetch(`${baseUrl}/api/bootstrap`);
  if (!bootstrapResponse.ok) {
    throw new Error(`Bootstrap failed with status ${bootstrapResponse.status}`);
  }

  const bootstrap = await bootstrapResponse.json();
  if (!bootstrap.appName || !Array.isArray(bootstrap.providerCatalog)) {
    throw new Error("Bootstrap payload did not contain the expected shape.");
  }

  console.log(`Smoke test passed on ${baseUrl}.`);
} finally {
  await new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}
