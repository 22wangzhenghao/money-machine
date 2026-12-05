import { handleAiHelper } from '../ai-helper.mjs';

export default {
  fetch(request) {
    const ip = request.headers.get('x-vercel-forwarded-for') || 'unknown';
    return handleAiHelper(request, ip);
  }
};
