import crypto from 'node:crypto';

// Structural transport boundary shared by Node/Express and the Vercel
// adapters. Incoming payload and header values remain untrusted.
type HttpHeaderRequest = { headers?: Readonly<Record<string, unknown>> | null };
export type HttpBodyRequest = HttpHeaderRequest & {
  method?: string;
  body?: unknown;
  [Symbol.asyncIterator]?: () => AsyncIterator<unknown>;
};
export type HttpJsonResponse = {
  statusCode: number;
  setHeader(name: string, value: string | number | readonly string[]): unknown;
  getHeader?(name: string): unknown;
  end(body: string): unknown;
};

function hasBodyStream(req: HttpBodyRequest): req is HttpBodyRequest & AsyncIterable<unknown> {
  return typeof req?.[Symbol.asyncIterator] === 'function';
}

export class ApiError extends Error {
  status: number;
  code: string;
  expose: boolean;
  constructor(status: number, code: string, message: string, expose = true) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.expose = expose;
  }
}

function firstHeader(value: unknown): string {
  return Array.isArray(value) ? String(value[0] ?? '') : String(value ?? '');
}

export function requestHeader(req: HttpHeaderRequest | null | undefined, name: string): string {
  return firstHeader(req?.headers?.[name.toLowerCase()]);
}

export function strictQueryValue(req:unknown,key:string):string{
  const query=req&&typeof req==='object'?(req as {query?:unknown}).query:undefined;
  if(!query||typeof query!=='object'||Array.isArray(query))return '';
  const value=(query as Record<string,unknown>)[key];
  return typeof value==='string'?value.trim():'';
}

export function sendJson(res: HttpJsonResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store, max-age=0');
  res.setHeader('pragma', 'no-cache');
  res.end(JSON.stringify(body));
}

function responseRequestId(res:HttpJsonResponse){
  const value=typeof res?.getHeader==='function'?res.getHeader('x-request-id'):undefined;
  return firstHeader(value).trim()||undefined;
}

function assertContentLengthWithinLimit(req:HttpHeaderRequest,maxBytes:number){
  const raw=requestHeader(req,'content-length').trim();
  if(!raw)return;
  if(!/^\d+$/.test(raw))throw new ApiError(400,'INVALID_CONTENT_LENGTH','Invalid Content-Length header.');
  const value=Number(raw);
  if(!Number.isSafeInteger(value)||value<0)throw new ApiError(400,'INVALID_CONTENT_LENGTH','Invalid Content-Length header.');
  if(value>maxBytes)throw new ApiError(413,'PAYLOAD_TOO_LARGE','Request is too large.');
}

export function methodNotAllowed(res: HttpJsonResponse, allowed: string[]) {
  res.setHeader('allow', allowed.join(', '));
  const requestId=responseRequestId(res);
  sendJson(res, 405, { error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED', ...(requestId?{requestId}:{}) });
}

export function assertSameOrigin(req: HttpHeaderRequest) {
  const site = requestHeader(req, 'sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') {
    throw new ApiError(403, 'CROSS_SITE_REQUEST', 'Cross-site request blocked.');
  }

  const origin = requestHeader(req, 'origin');
  if (!origin) {
    if (site === 'same-origin' || site === 'none') return;
    throw new ApiError(403, 'ORIGIN_REQUIRED', 'Request origin is required.');
  }

  const forwardedHost = requestHeader(req, 'x-forwarded-host');
  const host = forwardedHost || requestHeader(req, 'host');
  const forwardedProto = requestHeader(req, 'x-forwarded-proto');
  // Packaged Windows serves the UI from an actual HTTP loopback socket while
  // NODE_ENV=production. Never infer HTTPS for that explicitly bounded local
  // origin; normal web production must continue to require HTTPS.
  const desktopLoopback = process.env.RHEOMIQ_DESKTOP === '1'
    && !forwardedHost
    && /^127\.0\.0\.1:\d{1,5}$/.test(host);
  const proto = forwardedProto || (desktopLoopback ? 'http' : process.env.NODE_ENV === 'production' ? 'https' : 'http');
  if (!host) throw new ApiError(403, 'ORIGIN_INVALID', 'Request origin is invalid.');

  let parsed: URL;
  try { parsed = new URL(origin); }
  catch { throw new ApiError(403, 'ORIGIN_INVALID', 'Request origin is invalid.'); }

  if (parsed.host !== host || parsed.protocol !== `${proto}:`) {
    throw new ApiError(403, 'ORIGIN_MISMATCH', 'Cross-origin request blocked.');
  }
}

export async function readJsonBody(req: HttpBodyRequest, maxBytes = 5 * 1024 * 1024): Promise<unknown> {
  const contentType = requestHeader(req, 'content-type').toLowerCase();
  if (contentType && !contentType.startsWith('application/json')) {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected application/json.');
  }

  assertContentLengthWithinLimit(req,maxBytes);

  if (req.body !== undefined) {
    const body=req.body;
    if(typeof body==='string'||Buffer.isBuffer(body)||body instanceof Uint8Array){
      const raw=typeof body==='string'?body:Buffer.from(body).toString('utf8');
      if(Buffer.byteLength(raw,'utf8')>maxBytes)throw new ApiError(413,'PAYLOAD_TOO_LARGE','Request is too large.');
      try{return raw?JSON.parse(raw):{};}
      catch{throw new ApiError(400,'INVALID_JSON','Invalid JSON payload.');}
    }
    let raw:string;
    try{raw=JSON.stringify(body);}
    catch{throw new ApiError(400,'INVALID_JSON','Invalid JSON payload.');}
    if(typeof raw!=='string')throw new ApiError(400,'INVALID_JSON','Invalid JSON payload.');
    if(Buffer.byteLength(raw,'utf8')>maxBytes)throw new ApiError(413,'PAYLOAD_TOO_LARGE','Request is too large.');
    return body;
  }

  if(!hasBodyStream(req))throw new ApiError(400,'INVALID_JSON','Invalid JSON payload.');
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer=copyBoundedBinaryValue(chunk,maxBytes);
    total += buffer.byteLength;
    if (total > maxBytes) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request is too large.');
    chunks.push(buffer);
  }

  const raw = Buffer.concat(chunks).toString('utf8');
  try { return raw ? JSON.parse(raw) : {}; }
  catch { throw new ApiError(400, 'INVALID_JSON', 'Invalid JSON payload.'); }
}

export function copyBoundedBinaryValue(value:unknown,maxBytes:number):Buffer{
  let buffer:Buffer;
  if(Buffer.isBuffer(value))buffer=Buffer.from(value);
  else if(value instanceof Uint8Array)buffer=Buffer.from(value);
  else if(typeof value==='string')buffer=Buffer.from(value,'utf8');
  else throw new ApiError(400,'INVALID_BINARY_BODY','Invalid binary payload.');
  if(buffer.byteLength>maxBytes)throw new ApiError(413,'PAYLOAD_TOO_LARGE','Request is too large.');
  return buffer;
}

export async function readBinaryBody(req:HttpBodyRequest,maxBytes:number):Promise<Buffer>{
  assertContentLengthWithinLimit(req,maxBytes);

  const body=req&&typeof req==='object'?(req as {body?:unknown}).body:undefined;
  if(body!==undefined)return copyBoundedBinaryValue(body,maxBytes);

  if(!hasBodyStream(req))throw new ApiError(400,'INVALID_BINARY_BODY','Invalid binary payload.');
  const chunks:Buffer[]=[];
  let total=0;
  for await(const chunk of req){
    const buffer=copyBoundedBinaryValue(chunk,maxBytes);
    total+=buffer.byteLength;
    if(total>maxBytes)throw new ApiError(413,'PAYLOAD_TOO_LARGE','Request is too large.');
    chunks.push(buffer);
  }
  return Buffer.concat(chunks,total);
}

export async function handleApi(res: HttpJsonResponse, fn: (requestId: string) => Promise<void> | void) {
  const requestId = crypto.randomUUID();
  res.setHeader('x-request-id', requestId);
  try {
    await fn(requestId);
  } catch (error) {
    const apiError = error instanceof ApiError
      ? error
      : new ApiError(500, 'INTERNAL_ERROR', 'Unexpected server error.', false);

    if (!(error instanceof ApiError) || apiError.status >= 500) {
      console.error('[RheomIQ API]', {
        requestId,
        code: apiError.code,
        status: apiError.status,
        errorType: error instanceof Error ? error.name : typeof error,
      });
    }

    const message = apiError.expose ? apiError.message : 'Unexpected server error.';
    sendJson(res, apiError.status, { error: message, code: apiError.code, requestId });
  }
}
