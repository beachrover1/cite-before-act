// Vercel entry point: every /api/* request is rewritten to this one function (see vercel.json).
export { handler as default } from '../server/index.mjs';
