import { loadCorpus, type Passage } from "./data.js";
import { tokenize } from "./scoring.js";
import type { Answer } from "./schema.js";

/** BM25 retriever over the bundled statute/judgment corpus: a reference floor, not a strong system. */
export class Bm25Baseline {
  private readonly docs: { passage: Passage; tf: Map<string, number>; len: number }[];
  private readonly idf = new Map<string, number>();
  private readonly avgLen: number;

  constructor(
    corpus: Passage[] = loadCorpus(),
    private readonly k1 = 1.2,
    private readonly b = 0.75,
  ) {
    this.docs = corpus.map((passage) => {
      const tokens = tokenize(`${passage.citation.replace(/[:-]/g, " ")} ${passage.text}`);
      const tf = new Map<string, number>();
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
      return { passage, tf, len: tokens.length };
    });
    this.avgLen = this.docs.reduce((s, d) => s + d.len, 0) / Math.max(this.docs.length, 1);
    const df = new Map<string, number>();
    for (const d of this.docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    const n = this.docs.length;
    for (const [t, f] of df) this.idf.set(t, Math.log(1 + (n - f + 0.5) / (f + 0.5)));
  }

  search(query: string, k = 1): { passage: Passage; score: number }[] {
    const q = tokenize(query);
    return this.docs
      .map((d) => {
        let score = 0;
        for (const t of q) {
          const f = d.tf.get(t);
          if (!f) continue;
          score += (this.idf.get(t) ?? 0) * ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * d.len) / this.avgLen)));
        }
        return { passage: d.passage, score };
      })
      .filter((r) => r.score > 0)
      .sort((x, y) => y.score - x.score)
      .slice(0, k);
  }

  answer(questionId: string, question: string): Answer {
    const top = this.search(question, 1)[0];
    return { questionId, answer: top?.passage.text ?? "", citations: top ? [top.passage.citation] : [] };
  }
}
