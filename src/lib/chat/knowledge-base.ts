/**
 * Port of App\Services\KnowledgeBaseService. Documents the AI assistant may answer from: reference
 * notes (src/knowledge/*.md, e.g. CLUP facts with page numbers) and official ordinance texts
 * (src/knowledge/ordinance/*.md|txt).
 *
 * Reference notes are always included. Ordinance texts are included in full while they fit the
 * character budget; beyond that, the sections whose words best match the question are chosen.
 *
 * The files are bundled by the generated module knowledge-files.ts instead of read from disk, so they
 * load on Vercel serverless functions.
 */
import { phpTrim } from "@/lib/core/php";
import { KNOWLEDGE_FILES, type KnowledgeFile } from "./knowledge-files";
import { asciiLower, mbStrlen, strAscii } from "./php-text";

const ORDINANCE_BUDGET = 120_000;

const STOP_WORDS = ["the", "and", "for", "are", "what", "which", "where", "with", "this", "that", "can", "how", "does", "from", "into", "about", "there", "panabo", "city"];

type Document = { name: string; text: string };

const basename = (path: string) => path.slice(path.lastIndexOf("/") + 1);

const extension = (path: string) => {
  const name = basename(path);
  const dot = name.lastIndexOf(".");

  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
};

const byteOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export class KnowledgeBaseService {
  /** @param files the knowledge base, paths relative to src/knowledge (default: the bundled files) */
  constructor(private readonly files: readonly KnowledgeFile[] = KNOWLEDGE_FILES) {}

  hasOrdinance(): boolean {
    return this.ordinanceFiles().length > 0;
  }

  /** Knowledge text for the system prompt, each document fenced and labelled with its source. */
  build(question = ""): string {
    const blocks = this.referenceFiles().map((file) => this.fence("REFERENCE", basename(file.path), phpTrim(file.text)));

    const ordinance = this.ordinanceText(question);
    blocks.push(
      ordinance !== "" ? ordinance : "=== OFFICIAL ORDINANCE TEXT ===\nNot loaded yet. The Panabo City Zoning Ordinance text has not been added to TerraSpec.",
    );

    return blocks.join("\n\n");
  }

  private ordinanceText(question: string): string {
    const docs: Document[] = this.ordinanceFiles().map((file) => ({ name: basename(file.path), text: phpTrim(file.text) }));

    if (docs.reduce((sum, doc) => sum + mbStrlen(doc.text), 0) <= ORDINANCE_BUDGET) {
      return docs.map((doc) => this.fence("OFFICIAL ORDINANCE", doc.name, doc.text)).join("\n\n");
    }

    // Too long for the prompt: keep the best-matching sections (split on Markdown headings)
    const terms = this.terms(question);
    const sections: Array<Document & { title: string; score: number }> = [];
    for (const doc of docs) {
      const newline = doc.text.indexOf("\n");
      const title = (newline === -1 ? doc.text : doc.text.slice(0, newline)).trim();
      for (const piece of doc.text.split(/^(?=#{1,3} )/m)) {
        const section = phpTrim(piece);
        if (section === "") {
          continue;
        }
        const words = this.terms(section);
        sections.push({ name: doc.name, title, text: section, score: terms.filter((term) => words.includes(term)).length });
      }
    }

    // Array.prototype.sort is stable, like PHP 8's usort
    sections.sort((a, b) => b.score - a.score);

    const chosen: string[] = [];
    let used = 0;
    for (const section of sections) {
      const length = mbStrlen(section.text);
      if (used + length > ORDINANCE_BUDGET) {
        continue;
      }
      chosen.push(this.fence("OFFICIAL ORDINANCE (excerpt)", `${section.name}: ${section.title}`, section.text));
      used += length;
    }

    return chosen.join("\n\n");
  }

  /** Top-level Markdown files, by path. */
  private referenceFiles(): KnowledgeFile[] {
    return this.filesIn("", ["md"]);
  }

  /** Markdown and text files in ordinance/, except its README. */
  private ordinanceFiles(): KnowledgeFile[] {
    return this.filesIn("ordinance/", ["md", "txt"]).filter((file) => basename(file.path).toLowerCase() !== "readme.md");
  }

  private filesIn(directory: string, extensions: string[]): KnowledgeFile[] {
    return this.files
      .filter((file) => file.path.startsWith(directory) && !file.path.slice(directory.length).includes("/"))
      .filter((file) => extensions.includes(extension(file.path)))
      .sort((a, b) => byteOrder(a.path, b.path));
  }

  /** The distinct words of 3+ letters, minus stop words (Str::lower(Str::ascii())). */
  private terms(text: string): string[] {
    const words = asciiLower(strAscii(text)).match(/[a-z0-9-]{3,}/g) ?? [];

    return [...new Set(words.filter((word) => !STOP_WORDS.includes(word)))];
  }

  private fence(kind: string, name: string, text: string): string {
    return `=== ${kind}: ${name} ===\n${text}\n=== END ${name} ===`;
  }
}
