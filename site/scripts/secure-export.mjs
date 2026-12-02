import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const output = 'out';
const hashes = new Set();

async function collectInlineScripts(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await collectInlineScripts(path);
    } else if (entry.isFile() && entry.name.endsWith('.html')) {
      const html = (await readFile(path, 'utf8')).replace(/\r\n?/g, '\n');
      for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
        if (/(?:^|\s)src\s*=/i.test(attributes) || !body.trim()) continue;
        hashes.add(`'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
      }
    }
  }
}

await collectInlineScripts(output);
if (!hashes.size) throw new Error('Static export did not contain the expected inline scripts.');

const policy = [
  "default-src 'self'",
  `script-src 'self' https://static.cloudflareinsights.com/beacon.min.js https://static.cloudflareinsights.com/beacon.min.js/ ${[...hashes].sort().join(' ')}`,
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self' https://api.github.com/repos/McGeeLee/shike/releases/latest",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
].join('; ');

const header = `  Content-Security-Policy: ${policy}`;
if (Buffer.byteLength(header) > 2000) throw new Error('CSP exceeds the Cloudflare Pages header line limit.');

const template = await readFile('public/_headers', 'utf8');
if (!/^\/\*\s*$/m.test(template)) throw new Error('Expected a global rule in the Pages headers template.');

await writeFile(join(output, '_headers'), template.replace(/^\/\*$/m, `/*\n${header}`));
console.log(`Secured static Pages export with ${hashes.size} inline script hashes.`);
