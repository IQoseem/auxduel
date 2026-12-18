import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const config = JSON.parse(read("auxduel.config.json")) as Record<string, string>;
const readme = read("README.md");

const EM_DASH = "\u2014";

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

describe("identity block (byte-for-byte)", () => {
  it("config holds the exact four strings", () => {
    expect(config.name).toBe("AuxDuel");
    expect(config.tagline).toBe(`The crowd picks the next song ${EM_DASH} only the winning side pays`);
    expect(config.track).toBe("Show Me the Use Case: Fiber Network Product Hackathon");
    expect(config.pitch).toBe(
      "Two songs. Pick one. Back it with a tap. The crowd's favourite plays next, and if your song loses, your money comes straight back.",
    );
  });

  it("tagline uses an em dash (U+2014) with a space on each side, never a hyphen", () => {
    expect(config.tagline).toContain(` ${EM_DASH} `);
    expect(config.tagline).not.toMatch(/ - | -- | \u2013 /);
  });

  it("README carries each value exactly, labelled near the top", () => {
    const top = readme.split("\n").slice(0, 25).join("\n");
    expect(top).toContain(`**Name:** ${config.name}`);
    expect(top).toContain(`**Tagline:** ${config.tagline}`);
    expect(top).toContain(`**Track:** ${config.track}`);
    expect(top).toContain(`**Pitch:** ${config.pitch}`);
  });

  it("UI reads the identity from auxduel.config.json instead of retyping it", () => {
    const identitySrc = read("src/lib/identity.ts");
    expect(identitySrc).toMatch(/from "\.\.\/\.\.\/auxduel\.config\.json"/);

    const layout = read("src/app/layout.tsx");
    const landing = read("src/app/page.tsx");
    expect(layout).toMatch(/from "@\/lib\/identity"/);
    expect(landing + read("src/components/Landing.tsx")).toMatch(/from "@\/lib\/identity"/);

    // No source file may hard-code the tagline, track or pitch.
    const files = walk(path.join(root, "src")).filter((f) => /\.(tsx?|jsx?)$/.test(f));
    for (const f of files) {
      const src = fs.readFileSync(f, "utf8");
      for (const key of ["tagline", "track", "pitch"] as const) {
        expect(src.includes(config[key]), `${path.relative(root, f)} retypes ${key}`).toBe(false);
      }
    }
  });
});
