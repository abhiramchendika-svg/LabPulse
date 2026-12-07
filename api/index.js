// Vercel Function: the whole LabPulse server (REST API + WebSockets).
// The web app itself is served by Vercel's CDN from apps/web/dist. See vercel.json.
import { createVercelServer } from '../apps/gateway/dist/vercel.js';

export default createVercelServer();
