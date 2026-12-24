// The server on Vercel. The database address is given to it by Vercel; it appears nowhere else.
import { neon } from "@neondatabase/serverless";
import { api, rpcOver } from "../core.js";

const sql = neon(process.env.DATABASE_URL);
export default { fetch: api({ rpc: rpcOver((text, values) => sql.query(text, values)) }) };
