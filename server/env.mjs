// Minimal .env loader and credential check. Real environment variables win over the file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function loadEnv(file = path.resolve(process.cwd(), '.env')) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return false; }
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    let value = m[2].trim();
    const quoted = /^(['"])(.*)\1$/.exec(value);
    if (quoted) value = quoted[2]; else value = value.replace(/\s+#.*$/, '');
    if (value !== '' && process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
  return true;
}

function hasAnthropicProfile() {
  try { return fs.readdirSync(path.join(os.homedir(), '.config', 'anthropic')).length > 0; } catch { return false; }
}

/** @returns {{live: boolean, missing: string[]}} names only; values never leave this process */
export function credentialStatus(env = process.env) {
  const missing = [];
  if (!env.TAVILY_API_KEY) missing.push('TAVILY_API_KEY');
  if (!env.ANTHROPIC_API_KEY && !env.ANTHROPIC_AUTH_TOKEN && !hasAnthropicProfile()) missing.push('ANTHROPIC_API_KEY');
  return { live: missing.length === 0, missing };
}
