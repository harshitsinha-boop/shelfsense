// Imported first by every script: loads .env.local then .env (Node >= 20.12).
for (const f of ['.env.local', '.env']) {
  try { process.loadEnvFile(f); } catch { /* file missing is fine */ }
}
