import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { KNOWLEDGE_FILES, type KnowledgeFile } from "@/lib/chat/knowledge-files";
import { KnowledgeBaseService } from "@/lib/chat/knowledge-base";

const KNOWLEDGE_DIR = "src/knowledge";
const MODULE_PATH = "src/lib/chat/knowledge-files.ts";
const LARAVEL_KNOWLEDGE_DIR = "laravel/resources/knowledge";
/** Rewritten for this app (self sign-up, print pages instead of PDF downloads), so it differs from Laravel's. */
const OWN_FILES = new Set(["terraspec-user-guide.md"]);

/** Every file under a directory, as forward-slash paths relative to it, sorted. */
function filesUnder(directory: string): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        walk(path);
      } else {
        found.push(relative(directory, path).split("\\").join("/"));
      }
    }
  };
  walk(directory);

  return found.sort();
}

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

/** The generated module's source for the files on disk. */
function generatedModule(): string {
  const entries = filesUnder(KNOWLEDGE_DIR).map((path) => `  { path: ${JSON.stringify(path)}, text: ${JSON.stringify(read(join(KNOWLEDGE_DIR, path)))} },`);

  return [
    "// Generated from src/knowledge/**, the source of truth for TerraSpec AI's knowledge base. Do not edit by hand:",
    "// change the files there, then run `UPDATE_KNOWLEDGE=1 npx vitest run tests/chat/knowledge-base.test.ts`.",
    "// Bundled as strings so the knowledge base loads on Vercel serverless without reading the file system.",
    "",
    "export type KnowledgeFile = { path: string; text: string };",
    "",
    "export const KNOWLEDGE_FILES: readonly KnowledgeFile[] = [",
    ...entries,
    "];",
    "",
  ].join("\n");
}

describe("knowledge files", () => {
  it("bundles every file of src/knowledge", () => {
    if (process.env.UPDATE_KNOWLEDGE) {
      writeFileSync(MODULE_PATH, generatedModule());
    }

    expect(read(MODULE_PATH), "regenerate with UPDATE_KNOWLEDGE=1").toBe(generatedModule());
    expect(KNOWLEDGE_FILES.map((f) => f.path)).toEqual([
      "building-permits-national.md",
      "clup-panabo-2020-2029.md",
      "ordinance/README.md",
      "terraspec-user-guide.md",
      "zoning-map-2020-2029.md",
    ]);
  });

  // src/knowledge is the source of truth. The Laravel original (laravel/, when present) still has the same
  // files, and every file but the ones rewritten for this app is unchanged from it.
  it.skipIf(!existsSync(LARAVEL_KNOWLEDGE_DIR))("matches the Laravel knowledge base apart from the files rewritten for this app", () => {
    expect(filesUnder(KNOWLEDGE_DIR)).toEqual(filesUnder(LARAVEL_KNOWLEDGE_DIR));
    for (const path of filesUnder(KNOWLEDGE_DIR).filter((p) => !OWN_FILES.has(p))) {
      expect(read(join(KNOWLEDGE_DIR, path)), path).toBe(read(join(LARAVEL_KNOWLEDGE_DIR, path)));
    }
  });

  it("describes this app in the user guide: self sign-up, no forced password change, print pages", () => {
    const guide = read(join(KNOWLEDGE_DIR, "terraspec-user-guide.md"));

    expect(guide).toContain("A new account is a viewer");
    expect(guide).toContain("There is no forced password change at first sign-in");
    expect(guide).not.toContain("must change its password");
    expect(guide).not.toContain("downloads a PDF");
    expect(guide).toContain("print-ready");
  });

  it("loads every reference file into the prompt and reports the missing ordinance", () => {
    const kb = new KnowledgeBaseService();
    const built = kb.build("Where can I build a house?");

    expect(kb.hasOrdinance()).toBe(false);
    for (const name of ["building-permits-national.md", "clup-panabo-2020-2029.md", "terraspec-user-guide.md", "zoning-map-2020-2029.md"]) {
      expect(built).toContain(`=== REFERENCE: ${name} ===\n`);
      expect(built).toContain(`\n=== END ${name} ===`);
    }
    expect(built).toContain("Urbanizable land = total land area");
    expect(built).toContain("Locational Clearance");
    expect(built.endsWith("=== OFFICIAL ORDINANCE TEXT ===\nNot loaded yet. The Panabo City Zoning Ordinance text has not been added to TerraSpec.")).toBe(true);
    expect(built).not.toContain("Official ordinance texts for the TerraSpec AI assistant");
  });

  it("fences each document with its source name, in file name order", () => {
    const kb = new KnowledgeBaseService([
      { path: "b.md", text: "\n Second \n" },
      { path: "a.md", text: "First" },
      { path: "notes.txt", text: "Not a reference" },
    ]);

    expect(kb.build()).toBe(
      "=== REFERENCE: a.md ===\nFirst\n=== END a.md ===\n\n=== REFERENCE: b.md ===\nSecond\n=== END b.md ===\n\n" +
        "=== OFFICIAL ORDINANCE TEXT ===\nNot loaded yet. The Panabo City Zoning Ordinance text has not been added to TerraSpec.",
    );
  });
});

// Port of laravel/tests/Unit/KnowledgeBaseServiceTest.php
describe("KnowledgeBaseService", () => {
  const base: KnowledgeFile[] = [
    { path: "clup.md", text: "# CLUP notes\n- Urbanizable land: 1,467.97 ha. [CLUP p.144]" },
    { path: "ordinance/README.md", text: "Instructions for adding ordinance files." },
  ];

  it("includes reference notes and reports a missing ordinance", () => {
    const kb = new KnowledgeBaseService(base);

    expect(kb.hasOrdinance()).toBe(false);
    expect(kb.build()).toContain("1,467.97 ha");
    expect(kb.build()).toContain("Not loaded yet");
    expect(kb.build()).not.toContain("Instructions for adding ordinance files");
  });

  it("loads official ordinance text when a file is added", () => {
    const kb = new KnowledgeBaseService([
      ...base,
      { path: "ordinance/zoning-ordinance.md", text: "# Ordinance No. 1: Zoning Ordinance\n## Section 5. General Commercial Zone\nRetail and offices are allowed." },
      { path: "ordinance/hazards.txt", text: "Hazard ordinance" },
      { path: "ordinance/scan.pdf", text: "binary" },
    ]);

    expect(kb.hasOrdinance()).toBe(true);
    expect(kb.build()).toContain("OFFICIAL ORDINANCE: zoning-ordinance.md");
    expect(kb.build()).toContain("Section 5. General Commercial Zone");
    expect(kb.build()).toContain("=== OFFICIAL ORDINANCE: hazards.txt ===\nHazard ordinance\n=== END hazards.txt ===");
    expect(kb.build()).not.toContain("binary");
    expect(kb.build()).not.toContain("Not loaded yet");
  });

  it("picks the sections matching the question when the ordinance is too long", () => {
    const filler = "Lorem ipsum dolor sit amet. ".repeat(2500);
    let text = "# Ordinance No. 1: Zoning Ordinance\n";
    for (let i = 1; i <= 4; i++) {
      text += `## Section ${i}. Residential Zone rules\n${filler}\n`;
    }
    text += "## Section 9. Mangrove Buffer\nNo structures within the mangrove buffer.\n";

    const built = new KnowledgeBaseService([...base, { path: "ordinance/zoning-ordinance.md", text }]).build("Can I build near the mangrove buffer?");

    expect(built).toContain("Section 9. Mangrove Buffer");
    expect(built).toContain("=== OFFICIAL ORDINANCE (excerpt): zoning-ordinance.md: # Ordinance No. 1: Zoning Ordinance ===\n## Section 9. Mangrove Buffer");
    expect(built.length).toBeLessThan(text.length);
  });
});
