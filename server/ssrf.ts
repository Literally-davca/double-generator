import dns from "node:dns/promises";
import net from "node:net";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_REDIRECTS = 3;

/**
 * Checks whether an IPv4 or IPv6 address belongs to a private, loopback,
 * link-local, carrier-grade NAT, multicast, or unspecified range.
 */
export function isBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::" || lower.startsWith("0:")) return true;
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // ULA fc00::/7
    if (lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb")) {
      return true; // link-local fe80::/10
    }
    if (lower.startsWith("ff")) return true; // multicast
    // IPv4-mapped IPv6 ::ffff:127.0.0.1
    const v4Match = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (v4Match) return isBlockedIp(v4Match[1]);
    return false;
  }

  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL format");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Only http:// and https:// URLs are allowed");
  }

  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error("Local or internal hostnames are blocked for security");
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error("Private or loopback IP addresses are blocked for security");
    }
    return url;
  }

  const records = await dns.lookup(host, { all: true });
  if (!records.length) {
    throw new Error("Hostname did not resolve");
  }
  for (const rec of records) {
    if (isBlockedIp(rec.address)) {
      throw new Error("Resolved IP address is private or loopback (SSRF blocked)");
    }
  }

  return url;
}

/**
 * Safely fetches a public image URL with SSRF protection, redirect re-validation,
 * MIME verification, and a 10 MB size cap, returning a data URL.
 */
export async function fetchPublicImageAsDataUrl(rawUrl: string): Promise<{
  dataUrl: string;
  mimeType: string;
  filename: string;
}> {
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const parsed = await assertSafePublicUrl(currentUrl);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);

    try {
      const res = await fetch(parsed.toString(), {
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "DoubleGenerator-MCP/1.0",
          Accept: "image/*,*/*;q=0.8",
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc || hop === MAX_REDIRECTS) {
          throw new Error("Too many redirects while fetching image");
        }
        currentUrl = new URL(loc, parsed).toString();
        continue;
      }

      if (!res.ok) {
        throw new Error(`Image fetch failed with HTTP ${res.status}`);
      }

      const contentType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!contentType.startsWith("image/")) {
        throw new Error(`URL did not return an image (Content-Type: ${contentType || "unknown"})`);
      }

      const contentLen = Number(res.headers.get("content-length") || "0");
      if (contentLen > MAX_IMAGE_BYTES) {
        throw new Error("Image exceeds 10 MB maximum size limit");
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error("Empty image response body");

      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > MAX_IMAGE_BYTES) {
            throw new Error("Image exceeds 10 MB maximum size limit");
          }
          chunks.push(value);
        }
      }

      const buf = Buffer.concat(chunks);
      const dataUrl = `data:${contentType};base64,${buf.toString("base64")}`;
      const pathPart = parsed.pathname.split("/").pop() || "image";
      const filename = decodeURIComponent(pathPart).replace(/\.[^.]+$/, "").trim() || "image";
      return { dataUrl, mimeType: contentType, filename };
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new Error("Failed to fetch image");
}

/**
 * Normalizes an image input coming from an MCP tool (either raw SVG code,
 * base64 / data URL, or a public HTTPS URL) into a valid data URL.
 */
export async function resolveMcpImageInput(input: {
  imageDataUrl?: string;
  svgCode?: string;
  imageUrl?: string;
  filename?: string;
}): Promise<{ dataUrl: string; filename: string }> {
  if (input.svgCode && input.svgCode.trim().length > 0) {
    let svg = input.svgCode.trim();
    if (!svg.startsWith("<svg")) {
      throw new Error("svgCode must start with an <svg ...> root element");
    }
    if (!svg.includes("xmlns=")) {
      svg = svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    return { dataUrl, filename: input.filename || "svg-symbol" };
  }

  if (input.imageDataUrl && input.imageDataUrl.trim().length > 0) {
    const trimmed = input.imageDataUrl.trim();
    if (trimmed.startsWith("data:image/")) {
      if (trimmed.length > MAX_IMAGE_BYTES * 1.45) {
        throw new Error("Image data URL exceeds 10 MB limit");
      }
      return { dataUrl: trimmed, filename: input.filename || "image" };
    }
    // Raw base64 fallback -> assume PNG
    const dataUrl = `data:image/png;base64,${trimmed}`;
    return { dataUrl, filename: input.filename || "image" };
  }

  if (input.imageUrl && input.imageUrl.trim().length > 0) {
    const fetched = await fetchPublicImageAsDataUrl(input.imageUrl.trim());
    return {
      dataUrl: fetched.dataUrl,
      filename: input.filename || fetched.filename,
    };
  }

  throw new Error("Provide one of: imageDataUrl, svgCode, or imageUrl");
}
