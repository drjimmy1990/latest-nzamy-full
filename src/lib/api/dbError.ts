import { NextResponse } from "next/server";
import {
  DB_ERROR_AR, WRITE_REFUSED_AR, dbErrorBody, demoRefusal, isRefusedWrite, limitRefusal, limitRefusalBody, logDbError,
} from "@/lib/api/dbErrorCore";

export { DB_ERROR_AR, logDbError } from "@/lib/api/dbErrorCore";

/**
 * Log a failed database / storage call server-side and answer the client with
 * a fixed message (SAST-06). The raw error text, code, details and hint never
 * reach the response body.
 *
 *   if (error) return dbErrorJson("chat/rooms GET", error);
 *
 * `status` defaults to 500; pass the route's existing status to keep it.
 * `message` replaces the default Arabic sentence when the route already had
 * its own fixed text. `extra` adds the route's own fields (never error text).
 *
 * Not to be confused with the route-local `dbErrorResponse` mappers in
 * lawyer/contracts, lawyer/work-sessions and research/items: those map known
 * SQLSTATE codes to {status, message} and stay as they are.
 */
export function dbErrorJson(
  tag: string,
  err: unknown,
  status = 500,
  opts: { message?: string; extra?: Record<string, unknown>; headers?: HeadersInit } = {},
): NextResponse {
  logDbError(tag, err);
  // S3 / R11 (20261125_50): a demo account refused by the database gets its
  // own fixed sentence and a 403, whatever the route passed.
  const demo = demoRefusal(err);
  if (demo) {
    return NextResponse.json(dbErrorBody(demo.message, opts.extra), {
      status: demo.status,
      ...(opts.headers ? { headers: opts.headers } : {}),
    });
  }
  // S9 / seat cap (20261126_50): a plan limit or a full firm gets its own
  // sentence, a 403 and the link to act on it.
  const limit = limitRefusal(err);
  if (limit) {
    return NextResponse.json(limitRefusalBody(limit, opts.extra), {
      status: limit.status,
      ...(opts.headers ? { headers: opts.headers } : {}),
    });
  }
  return NextResponse.json(dbErrorBody(opts.message ?? DB_ERROR_AR, opts.extra), {
    status,
    ...(opts.headers ? { headers: opts.headers } : {}),
  });
}

/** dbErrorJson for a write: one the database refused to this caller is a 403 that says so, not a failure. */
export function dbWriteErrorJson(tag: string, err: unknown): NextResponse {
  return isRefusedWrite(err) ? dbErrorJson(tag, err, 403, { message: WRITE_REFUSED_AR }) : dbErrorJson(tag, err);
}
