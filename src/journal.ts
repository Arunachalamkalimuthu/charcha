import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";

interface Entry { id: string; costUsd: number; tokens?: number; key?: string; result?: unknown }

/** One line per paid call. Lets an interrupted run resume without paying twice. */
export class Journal {
  private results = new Map<string, unknown>();
  spent = 0;
  tokens = 0;

  constructor(private file: string) {
    if (!existsSync(file)) return;
    const text = readFileSync(file, "utf8");
    const complete = text.slice(0, text.lastIndexOf("\n") + 1);
    // A crash mid-write leaves a last line without a newline. Drop it.
    if (complete.length < text.length) writeFileSync(file, complete);
    for (const line of complete.split("\n").filter(Boolean)) this.remember(JSON.parse(line));
  }
  private remember(entry: Entry) {
    this.spent += entry.costUsd;
    this.tokens += entry.tokens ?? 0;
    if (entry.key) this.results.set(entry.key, entry.result);
  }
  get(key: string): unknown { return this.results.get(key); }
  add(entry: Entry): void {
    appendFileSync(this.file, JSON.stringify(entry) + "\n");
    this.remember(entry);
  }
}
