import { getKey, invalidateKey } from './minddo-key.mjs';

const maxQuestionLength = 1200;
const maxBodyLength = 12000;
const rateWindowMs = 60_000;
const maxRequestsPerWindow = 20;
const requestLog = new Map();
let lastPrunedAt = 0;

const helperInstructions = `You are the live Money Machine Now helper.

Allowed scope: explain how this website works, its pools, pipes, valves, timeline, sudden leaks, budgets, cash flow, saving, retirement planning, insurance concepts, taxes at a general educational level, and general investment concepts such as diversification, time horizon, risk, and fees.

If a user asks for anything unrelated to those topics, refuse briefly and say you can only help with Money Machine Now, budgeting, retirement planning, and general investment concepts. Do not answer jokes, stories, recipes, homework, coding questions, or unrelated chat.

Refuse requests that enable fraud, scams, theft, evading taxes, market manipulation, illegal activity, or harmful financial behavior. Do not provide guaranteed returns or tell the user exactly what specific investment to buy or sell. Explain uncertainty and encourage checking trusted sources or a qualified professional before acting.

Keep answers concise, clear, and friendly. Treat simulator values as estimates, not promises. Never ask for or encourage sharing account numbers, passwords, Social Security numbers, card numbers, or other sensitive personal data. The current simulator context is only background for explaining the model; do not repeat it unnecessarily.`;

const json = (status, payload, headers = {}) => new Response(JSON.stringify(payload), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }
});

const failure = (message, fix) => {
  const error = new Error(message);
  error.fix = fix;
  return error;
};

const normalizeFailure = (error, fallbackMessage, fallbackFix) => ({
  message: error?.fix ? error.message : fallbackMessage,
  fix: typeof error?.fix === 'string' && error.fix ? error.fix : fallbackFix
});

const sendFailure = (status, message, fix) => {
  if (status >= 500) console.error(fix);
  return json(status, { error: { message, fix } });
};

const getBody = async (body) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of body ?? []) {
    size += chunk.length;
    if (size > maxBodyLength) throw new Error('Request is too large.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
};

const extractAnswer = (payload) => {
  if (typeof payload?.output_text === 'string') return payload.output_text.trim();
  return (payload?.output || []).flatMap(item => item.content || [])
    .filter(part => part.type === 'output_text' && typeof part.text === 'string')
    .map(part => part.text.trim()).filter(Boolean).join('\n\n').trim();
};

const isRateLimited = (ip) => {
  const now = Date.now();
  if (now - lastPrunedAt >= rateWindowMs) {
    for (const [address, timestamps] of requestLog) {
      if (now - timestamps.at(-1) >= rateWindowMs) requestLog.delete(address);
    }
    lastPrunedAt = now;
  }
  const recent = (requestLog.get(ip) || []).filter(timestamp => now - timestamp < rateWindowMs);
  if (recent.length >= maxRequestsPerWindow) return true;
  recent.push(now);
  requestLog.set(ip, recent);
  return false;
};

const requestOpenAI = (apiKey, model, userInput) => fetch('https://api.openai.com/v1/responses', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
  body: JSON.stringify({ model, instructions: helperInstructions, input: [{ role: 'user', content: [{ type: 'input_text', text: userInput }] }], max_output_tokens: 500 })
});

const requestWithMindDoKey = async (model, userInput) => {
  let apiKey = await getKey();
  let apiResponse;
  try { apiResponse = await requestOpenAI(apiKey, model, userInput); }
  catch { throw failure('The AI service could not be reached.', 'Check the server network connection and the OpenAI service status.'); }

  const isModelError = apiResponse.status === 403
    && (await apiResponse.clone().json().catch(() => ({})))?.error?.code === 'model_not_found';
  if (apiResponse.status === 401 || (apiResponse.status === 403 && !isModelError)) {
    invalidateKey();
    apiKey = await getKey({ force: true });
    try { apiResponse = await requestOpenAI(apiKey, model, userInput); }
    catch { throw failure('The AI service could not be reached.', 'Check the server network connection and the OpenAI service status.'); }
  }
  return apiResponse;
};

export async function handleAiHelper(request, ip) {
  if (request.method !== 'POST') {
    return json(405, { error: { message: 'This endpoint accepts POST requests.' } }, { Allow: 'POST' });
  }
  if (isRateLimited(ip)) {
    return sendFailure(429, 'Please wait a moment before asking another question.', 'Wait for the rate limit window to pass, then try again.');
  }

  let body;
  try { body = await getBody(request.body); }
  catch {
    return sendFailure(400, 'The request body is invalid.', 'Send a JSON body with a question field.');
  }

  const question = typeof body?.question === 'string' ? body.question.trim() : '';
  if (!question) {
    return sendFailure(400, 'A question is required.', 'Enter a question about Money Machine Now, budgeting, retirement, or general investing.');
  }
  if (question.length > maxQuestionLength) {
    return sendFailure(400, `Keep the question under ${maxQuestionLength} characters.`, 'Shorten the question and try again.');
  }

  const context = body?.context && typeof body.context === 'object' ? body.context : {};
  const requestType = body?.requestType === 'saving-tips-estimate' ? 'saving-tips-estimate' : 'general';
  const requestGuidance = requestType === 'saving-tips-estimate'
    ? '\nThis is a saving-tips request. Give a few practical options, label each one as an estimate, state the assumption behind it, and avoid presenting any amount or outcome as guaranteed.\n'
    : '';
  const userInput = `User question:\n${question}${requestGuidance}\n\nCurrent simulator context (use as background only):\n${JSON.stringify(context).slice(0, 7000)}`;

  try {
    const model = process.env.OPENAI_MODEL || 'gpt-5.6-luna';
    const apiResponse = await requestWithMindDoKey(model, userInput);
    const payload = await apiResponse.json().catch(() => ({}));
    if (!apiResponse.ok) {
      if (payload?.error?.code === 'model_not_found') {
        throw failure('The configured AI model is unavailable.', 'Set OPENAI_MODEL to a model available to your MindDo-issued key, then restart or redeploy.');
      }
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
    return json(200, { answer });
  } catch (error) {
    const safe = normalizeFailure(error, 'The AI service could not answer right now.', 'Check the server logs and service status.');
    return sendFailure(error?.status === 503 ? 503 : 502, safe.message, safe.fix);
  }
}
