import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT_DIR = path.resolve(import.meta.dirname, "..");

interface HostHandle {
  id: string;
  host?: string;
  baseUrl?: string;
  hostPattern?: string;
  hostRegex?: string;
  allowedPaths?: string[];
}

interface HostsManifest {
  schemaVersion: number;
  protocol: string;
  categories: {
    wordpressApi: {
      description: string;
      handles: HostHandle[];
    };
    cloudflareDeployments: {
      description: string;
      handles: HostHandle[];
    };
  };
}

const RAW_SECRET_PATTERNS = [
  /\bBearer\s+[A-Za-z0-9._-]{16,}/i,
  /\bsk_[A-Za-z0-9]{16,}/,
  /\bghp_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /CLOUDFLARE_API_TOKEN\s*=\s*["']?[A-Za-z0-9_-]{12,}/,
  /AGENTMAIL_API_KEY\s*=\s*["']?[A-Za-z0-9_-]{12,}/,
  /WP_API_SECRET\s*=\s*["']?[A-Za-z0-9_-]{12,}/,
];

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), "utf8");
}

function assertNoRawSecrets(content: string): void {
  for (const pattern of RAW_SECRET_PATTERNS) {
    expect(content).not.toMatch(pattern);
  }
}

describe("repository guardrails", () => {
  it("targets Cloudflare Workers via Alchemy instead of Netlify", () => {
    expect(fs.existsSync(path.join(ROOT_DIR, "netlify.toml"))).toBe(false);

    const alchemyConfig = readRepoFile("alchemy.run.ts");
    expect(alchemyConfig).toContain("@alchemy.run/cloudflare");
    expect(alchemyConfig).toContain("Cloudflare.Website.Nuxt");
    expect(alchemyConfig).toContain("thebikechallenge.cc");
    expect(alchemyConfig.toLowerCase()).not.toContain("netlify");

    const deployWorkflow = readRepoFile(
      ".github/workflows/deploy-cloudflare.yml",
    );
    expect(deployWorkflow).toContain("yarn alchemy deploy");
    expect(deployWorkflow).toContain("CLOUDFLARE_ACCOUNT_ID");
    expect(deployWorkflow.toLowerCase()).not.toContain("netlify");
  });

  it("preserves app/data/site-content.json and parses cleanly", () => {
    const raw = readRepoFile("app/data/site-content.json");
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    expect(parsed).toBeTypeOf("object");
    expect(parsed).not.toBeNull();
    for (const key of [
      "global",
      "home",
      "offers",
      "blog",
      "event",
      "xmasLottery",
    ]) {
      expect(parsed[key]).toBeTypeOf("object");
      expect(parsed[key]).not.toBeNull();
    }
  });

  it("documents hosting, fallback, and visual rules in why/hosting-and-fallback.md", () => {
    const docPath = path.join(ROOT_DIR, "why/hosting-and-fallback.md");
    expect(fs.existsSync(docPath)).toBe(true);

    const content = readRepoFile("why/hosting-and-fallback.md");
    expect(content).not.toContain("\u2014");
    expect(content).toContain("Cloudflare Workers");
    expect(content).toContain("Alchemy");
    expect(content).toContain("app/data/site-content.json");
    expect(content).toContain("1280x800");
    expect(content).toContain("390x844");
    expect(content).toContain(".github/assets/");
    expect(content).not.toMatch(/deploy\s+(?:production\s+)?to\s+netlify/i);
    expect(content.toLowerCase()).not.toContain("netlify.app");
    assertNoRawSecrets(content);
  });

  it("defines allowed HTTPS host categories in hosts.json without secrets or Netlify hosts", () => {
    const hostsPath = path.join(ROOT_DIR, "hosts.json");
    expect(fs.existsSync(hostsPath)).toBe(true);

    const raw = readRepoFile("hosts.json");
    assertNoRawSecrets(raw);
    expect(raw.toLowerCase()).not.toContain("netlify");

    const manifest = JSON.parse(raw) as HostsManifest;
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.protocol).toBe("https");

    const wpHandles = manifest.categories.wordpressApi.handles;
    const cfHandles = manifest.categories.cloudflareDeployments.handles;
    expect(wpHandles.length).toBeGreaterThan(0);
    expect(cfHandles.length).toBeGreaterThan(0);

    expect(wpHandles.some((h) => h.host === "bike.moustachedesign.fyi")).toBe(
      true,
    );
    expect(cfHandles.some((h) => h.host === "thebikechallenge.cc")).toBe(true);
    expect(cfHandles.some((h) => h.host === "api.cloudflare.com")).toBe(true);

    for (const handle of [...wpHandles, ...cfHandles]) {
      expect(handle.id.length).toBeGreaterThan(0);
      if (handle.baseUrl) {
        const parsedUrl = new URL(handle.baseUrl);
        expect(parsedUrl.protocol).toBe("https:");
      }
      if (handle.hostRegex) {
        expect(() => new RegExp(handle.hostRegex!)).not.toThrow();
      }
    }
  });
});
