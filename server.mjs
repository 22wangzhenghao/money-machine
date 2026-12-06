import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleAiHelper } from './ai-helper.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const loadEnvFile = async (filePath) => {
  let contents;
  try { contents = await readFile(filePath, 'utf8'); }
  catch (error) { if (error?.code === 'ENOENT') return; throw error; }
  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator < 1) continue;
    const name = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (process.env[name] === undefined) process.env[name] = value;
  }
};
await loadEnvFile(path.join(root, '.env'));

const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '127.0.0.1';
const json = (res, status, payload) => {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
};

const sendFailure = (res, status, message, fix) => {
  const safeFix = typeof fix === 'string' && fix ? fix : 'Check the server logs and try again.';
  console.error(safeFix);
  json(res, status, { error: { message, fix: safeFix } });
};

const requestHandler = async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname === '/api/ai-helper') {
    const ip = req.socket.remoteAddress || 'local';
    const request = { method: req.method, body: req.iterator({ destroyOnReturn: false }) };
    const result = await handleAiHelper(request, ip);
    res.writeHead(result.status, Object.fromEntries(result.headers));
    res.end(await result.text());
    return;
  }
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    try {
      const html = await readFile(path.join(root, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html);
    } catch { sendFailure(res, 404, 'The website file could not be found.', 'Check that index.html exists beside server.mjs.'); }
    return;
  }
  sendFailure(res, 404, 'Not found.', 'Check the URL and HTTP method.');
};

const pfxPath = path.resolve(root, process.env.HTTPS_PFX || '.certs/localhost.pfx');
const loopback = ['127.0.0.1', 'localhost', '::1'].includes(host);
const httpFallbackAllowed = process.env.HTTPS_REQUIRED === '0'
  || (process.env.HTTPS_REQUIRED === undefined && loopback && !process.env.HTTPS_PFX);
let pfx;
try {
  pfx = await readFile(pfxPath);
} catch (error) {
  if (error.code !== 'ENOENT' || !httpFallbackAllowed) {
    console.error(`Could not read the HTTPS certificate at ${pfxPath} (${error.code}). Check the certificate path and permissions.`);
    process.exit(1);
  }
}

const protocol = pfx ? 'https' : 'http';
let server;
try {
  server = pfx
    ? createHttpsServer({ pfx, passphrase: process.env.HTTPS_PASSPHRASE || '' }, requestHandler)
    : createHttpServer(requestHandler);
} catch {
  console.error(`Could not load the HTTPS certificate at ${pfxPath}. Check the PFX file and HTTPS_PASSPHRASE.`);
  process.exit(1);
}

const urlHost = host.includes(':') ? `[${host}]` : host;
server.listen(port, host, () => console.log(`Money Machine Now is running at ${protocol}://${urlHost}:${server.address().port}/`));
