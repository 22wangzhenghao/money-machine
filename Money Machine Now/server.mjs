import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getKey, invalidateKey } from './minddo-key.mjs';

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
const model = process.env.OPENAI_MODEL || 'gpt-5.6-luna';
const maxQuestionLength = 1200;
const maxBodyLength = 12000;
const rateWindowMs = 60_000;
const maxRequestsPerWindow = 20;
const requestLog = new Map();

const helperInstructions = `You are the live Money Machine Now helper.

Allowed scope: explain how this website works, its pools, pipes, valves, timeline, sudden leaks, budgets, cash flow, saving, retirement planning, insurance concepts, taxes at a general educational level, and general investment concepts such as diversification, time horizon, risk, and fees.

If a user asks for anything unrelated to those topics, refuse briefly and say you can only help with Money Machine Now, budgeting, retirement planning, and general investment concepts. Do not answer jokes, stories, recipes, homework, coding questions, or unrelated chat.

Refuse requests that enable fraud, scams, theft, evading taxes, market manipulation, illegal activity, or harmful financial behavior. Do not provide guaranteed returns or tell the user exactly what specific investment to buy or sell. Explain uncertainty and encourage checking trusted sources or a qualified professional before acting.

Keep answers concise, clear, and friendly. Treat simulator values as estimates, not promises. Never ask for or encourage sharing account numbers, passwords, Social Security numbers, card numbers, or other sensitive personal data. The current simulator context is only background for explaining the model; do not repeat it unnecessarily.`;

const json = (res, status, payload) => {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
};

const failure = (message, fix) => {
  const error = new Error(message);
  error.fix = fix;
  return error;
};

const normalizeFailure = (error, fallbackMessage, fallbackFix) => ({
  message: typeof error?.message === 'string' && error.message ? error.message : fallbackMessage,
  fix: typeof error?.fix === 'string' && error.fix ? error.fix : fallbackFix
});

const sendFailure = (res, status, message, fix) => {
  const safeFix = typeof fix === 'string' && fix ? fix : 'Check the server logs and try again.';
  console.error(safeFix);
  json(res, status, { error: { message, fix: safeFix } });
};

const getBody = async (req) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBodyLength) throw new Error('Request is too large.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new Error('Request body must be valid JSON.'); }
};

const extractAnswer = (payload) => {
  if (typeof payload?.output_text === 'string') return payload.output_text.trim();
  return (payload?.output || []).flatMap(item => item.content || [])
    .filter(part => part.type === 'output_text' && typeof part.text === 'string')
    .map(part => part.text.trim()).filter(Boolean).join('\n\n').trim();
};

const isRateLimited = (ip) => {
  const now = Date.now();
  const recent = (requestLog.get(ip) || []).filter(timestamp => now - timestamp < rateWindowMs);
  recent.push(now);
  requestLog.set(ip, recent);
  return recent.length > maxRequestsPerWindow;
};

const requestOpenAI = (apiKey, userInput) => fetch('https://api.openai.com/v1/responses', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
  body: JSON.stringify({ model, instructions: helperInstructions, input: [{ role: 'user', content: [{ type: 'input_text', text: userInput }] }], max_output_tokens: 500 })
});

const requestWithMindDoKey = async (userInput) => {
  let apiKey = await getKey();
  let apiResponse;
  try { apiResponse = await requestOpenAI(apiKey, userInput); }
  catch { throw failure('The AI service could not be reached.', 'Check the server network connection and the OpenAI service status.'); }

  if (apiResponse.status === 401 || apiResponse.status === 403) {
    invalidateKey();
    apiKey = await getKey({ force: true });
    try { apiResponse = await requestOpenAI(apiKey, userInput); }
    catch { throw failure('The AI service could not be reached.', 'Check the server network connection and the OpenAI service status.'); }
  }
  return apiResponse;
};

const handleHelper = async (req, res) => {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'local').toString().split(',')[0].trim();
  if (isRateLimited(ip)) {
    sendFailure(res, 429, 'Please wait a moment before asking another question.', 'Wait for the rate limit window to pass, then try again.');
    return;
  }

  let body;
  try { body = await getBody(req); }
  catch (error) {
    sendFailure(res, 400, 'The request body is invalid.', 'Send a JSON body with a question field.');
    return;
  }

  const question = typeof body?.question === 'string' ? body.question.trim() : '';
  if (!question) {
    sendFailure(res, 400, 'A question is required.', 'Enter a question about Money Machine Now, budgeting, retirement, or general investing.');
    return;
  }
  if (question.length > maxQuestionLength) {
    sendFailure(res, 400, `Keep the question under ${maxQuestionLength} characters.`, 'Shorten the question and try again.');
    return;
  }

  const context = body?.context && typeof body.context === 'object' ? body.context : {};
  const userInput = `User question:\n${question}\n\nCurrent simulator context (use as background only):\n${JSON.stringify(context).slice(0, 7000)}`;

  try {
    const apiResponse = await requestWithMindDoKey(userInput);
    const payload = await apiResponse.json().catch(() => ({}));
    if (!apiResponse.ok) {
      if (apiResponse.status === 401 || apiResponse.status === 403) {
        throw failure('The AI key was rejected.', 'MindDo supplied a replacement key, but OpenAI rejected it again. Check the MindDo key configuration and permissions.');
      }
      if (apiResponse.status === 429) {
        throw failure('The AI service is busy right now.', 'Wait a moment and try the request again.');
      }
      throw failure('The AI service could not answer right now.', `OpenAI returned status ${apiResponse.status}. Check the server logs and service status.`);
    }
    const answer = extractAnswer(payload);
    if (!answer) throw failure('The AI service returned an empty answer.', 'Check the server logs and try the request again.');
    json(res, 200, { answer });
  } catch (error) {
    const safe = normalizeFailure(error, 'The AI service could not answer right now.', 'Check the server logs and service status.');
    sendFailure(res, 502, safe.message, safe.fix);
  }
};
const requestHandler = async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  if (req.method === 'POST' && url.pathname === '/api/ai-helper') { await handleHelper(req, res); return; }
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
