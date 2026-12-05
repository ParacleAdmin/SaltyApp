// Supabase Edge Function "api": the SaltyApp server.
// app.js is generated from server/ by `npm run build:api`; edit server/, not app.js.
import { handle } from './app.js';

Deno.serve(handle);
