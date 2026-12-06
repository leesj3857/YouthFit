import { NextResponse } from "next/server";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export const runtime = "nodejs";

/**
 * GET /api/frame-check?url=https://...
 * 공식 사이트를 우리 화면 안(iframe)에 띄울 수 있는지 응답 헤더로 미리 확인한다.
 * 브라우저는 iframe이 막혔는지 알려주지 않아서 서버에서 확인해야 한다.
 * - X-Frame-Options 가 있거나 CSP frame-ancestors 가 우리 주소를 허용하지 않으면 → 불가
 * - http:// 페이지 → https 인 우리 화면에서는 브라우저가 막으므로 불가
 */

type Result = { embeddable: boolean; reason?: "frame-options" | "csp" | "http" | "error"; url?: string };

const cache = new Map<string, { at: number; r: Result }>();
const TTL = 6 * 60 * 60 * 1000;
const MAX_HOPS = 4;

/** 내부망·로컬 주소로 요청을 보내지 않도록 (SSRF 방지) */
function isPrivate(ip: string): boolean {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")) return true;
    const m = v.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return m ? isPrivate(m[1]) : false;
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

async function safeHost(u: URL) {
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  if (u.username || u.password) return false;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true })).map((x) => x.address);
  return ips.length > 0 && !ips.some(isPrivate);
}

/** CSP frame-ancestors 가 우리 주소를 허용하는지 */
function ancestorsAllow(csp: string, origin: string) {
  const m = csp.match(/frame-ancestors([^;]*)/i);
  if (!m) return true;
  const sources = m[1].trim().split(/\s+/).filter(Boolean);
  const host = new URL(origin).host;
  return sources.some((s) => {
    if (s === "*") return true;
    const v = s.replace(/^https?:\/\//, "").replace(/\/$/, "");
    if (v.startsWith("*.")) return host.endsWith(v.slice(1));
    return v === host;
  });
}

async function check(raw: string, origin: string): Promise<Result> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { embeddable: false, reason: "error" };
  }
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    if (!(await safeHost(u).catch(() => false))) return { embeddable: false, reason: "error" };
    let res: Response;
    try {
      res = await fetch(u, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": "Mozilla/5.0 (compatible; YouthFit-FrameCheck/1.0)", Accept: "text/html" },
        signal: AbortSignal.timeout(6000),
      });
    } catch {
      return { embeddable: false, reason: "error" };
    }
    // 본문은 필요 없다 — 헤더만 보고 연결을 끊는다
    res.body?.cancel().catch(() => {});
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) {
      u = new URL(loc, u);
      continue;
    }
    if (u.protocol !== "https:") return { embeddable: false, reason: "http" };
    if (res.headers.get("x-frame-options")) return { embeddable: false, reason: "frame-options" };
    const csp = res.headers.get("content-security-policy");
    if (csp && !ancestorsAllow(csp, origin)) return { embeddable: false, reason: "csp" };
    if (res.status >= 400) return { embeddable: false, reason: "error" };
    return { embeddable: true, url: u.toString() };
  }
  return { embeddable: false, reason: "error" };
}

export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("url")?.trim() ?? "";
  if (!/^https?:\/\//i.test(raw) || raw.length > 2000) return NextResponse.json({ embeddable: false, reason: "error" } satisfies Result, { status: 400 });
  const origin = new URL(req.url).origin;
  const hit = cache.get(raw);
  let r: Result;
  if (hit && Date.now() - hit.at < TTL) r = hit.r;
  else {
    r = await check(raw, origin);
    if (cache.size > 1000) cache.clear();
    cache.set(raw, { at: Date.now(), r });
  }
  // 같은 주소는 CDN에서 하루 동안 재사용
  return NextResponse.json(r, { headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" } });
}
