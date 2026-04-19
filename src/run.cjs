(async () => {
  try {
    const { startServer } = await import("./server.mjs");
    await startServer();
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
})();
