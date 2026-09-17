import path from "node:path";

/**
 * Embeddings, computed locally.
 *
 * DeepSeek has no embeddings endpoint — there is no equivalent of
 * `/v1/embeddings` in its API, verified against api-docs.deepseek.com on
 * 2026-09-17 — so vectors cannot come from the model provider. They do not
 * need to: ingest is a batch job over a fixed corpus, so a local ONNX model
 * on this machine is fast enough, costs nothing and needs no key.
 *
 * The shape here matches lib/ai deliberately: one function, one local
 * implementation, easy to add a hosted one later. Nothing above this file
 * knows which model produced a vector — except the database, which records
 * it per source so that a model change is detectable. Changing the model
 * means re-embedding: `npm run ingest -- --all --reembed`.
 *
 * The runtime (`@huggingface/transformers`, ~300 MB with its ONNX runtime) is
 * deliberately NOT a package.json dependency: it would be downloaded by every
 * install and every CI run to serve a batch job that runs a few times a year.
 * `npm run embed:install` fetches the pinned version on demand.
 */

export const TRANSFORMERS_PACKAGE = "@huggingface/transformers";
export const TRANSFORMERS_VERSION = "4.3.0";

/** Must equal the width of `chunks.embedding` in the migration. */
export const EMBEDDING_DIM = 1024;

export type EmbedKind = "query" | "passage";

export interface EmbedModelSpec {
  /** The name recorded in `sources.embed_model`, as the model's authors write it. */
  id: string;
  /** The ONNX export actually loaded. */
  onnxRepo: string;
  dim: number;
  pooling: "cls" | "mean";
  /**
   * Some models were trained with an instruction prefix and score poorly
   * without it. E5 is one; BGE-M3 needs none.
   */
  prefix: Record<EmbedKind, string>;
  /** Longer input is truncated by the model, so the chunker stays under this. */
  maxInputTokens: number;
}

export const EMBED_MODELS: Readonly<Record<string, EmbedModelSpec>> = {
  "BAAI/bge-m3": {
    id: "BAAI/bge-m3",
    onnxRepo: "Xenova/bge-m3",
    dim: 1024,
    pooling: "cls",
    prefix: { query: "", passage: "" },
    maxInputTokens: 8192,
  },
  "intfloat/multilingual-e5-large": {
    id: "intfloat/multilingual-e5-large",
    onnxRepo: "Xenova/multilingual-e5-large",
    dim: 1024,
    pooling: "mean",
    prefix: { query: "query: ", passage: "passage: " },
    maxInputTokens: 512,
  },
};

export const DEFAULT_EMBED_MODEL = "BAAI/bge-m3";

export class EmbedderUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmbedderUnavailableError";
  }
}

export function embedModelId(env: Record<string, string | undefined> = process.env): string {
  return env.EMBED_MODEL?.trim() || DEFAULT_EMBED_MODEL;
}

export function modelSpec(id: string = embedModelId()): EmbedModelSpec {
  const spec = EMBED_MODELS[id];
  if (!spec) {
    throw new EmbedderUnavailableError(
      `EMBED_MODEL is "${id}", which this pipeline does not know. Known models: ${Object.keys(EMBED_MODELS).join(", ")}. Adding one means a row in EMBED_MODELS and, if its width differs from ${EMBEDDING_DIM}, a migration.`,
    );
  }
  if (spec.dim !== EMBEDDING_DIM) {
    throw new EmbedderUnavailableError(
      `${id} produces ${spec.dim}-dimensional vectors but chunks.embedding is vector(${EMBEDDING_DIM}). Alter the column and re-ingest before switching.`,
    );
  }
  return spec;
}

export interface Embedder {
  readonly model: string;
  readonly dim: number;
  readonly maxInputTokens: number;
  embed(texts: string[], kind?: EmbedKind): Promise<number[][]>;
}

export interface EmbedderOptions {
  model?: string;
  /** Texts per forward pass. Larger is faster until it is out of memory. */
  batchSize?: number;
  cacheDir?: string;
  onProgress?: (done: number, total: number) => void;
}

/** The slice of transformers.js this file uses, typed locally so the package stays optional. */
interface FeatureExtractionOutput {
  dims: number[];
  tolist(): number[][];
}
type Extractor = (
  texts: string[],
  options: { pooling: "cls" | "mean"; normalize: boolean },
) => Promise<FeatureExtractionOutput>;
interface TransformersModule {
  pipeline: (task: string, model: string, options?: Record<string, unknown>) => Promise<Extractor>;
  env: { cacheDir?: string; allowLocalModels?: boolean };
}

async function loadTransformers(): Promise<TransformersModule> {
  // A non-literal specifier keeps this out of the Next.js build graph and
  // out of `tsc`'s module resolution: nothing on the request path imports
  // this file, and nobody should have to install 300 MB to run the tests.
  const specifier = TRANSFORMERS_PACKAGE;
  try {
    return (await import(specifier)) as unknown as TransformersModule;
  } catch (err) {
    throw new EmbedderUnavailableError(
      `The local embedder is not installed. Run:\n\n  npm run embed:install\n\n(which installs ${TRANSFORMERS_PACKAGE}@${TRANSFORMERS_VERSION} without saving it). Original error: ${(err as Error).message}`,
    );
  }
}

/**
 * Loads the model once and embeds in batches. The first call downloads the
 * weights (~2 GB for BGE-M3) into `.models/`; later runs are offline.
 */
export async function getEmbedder(options: EmbedderOptions = {}): Promise<Embedder> {
  const spec = modelSpec(options.model ?? embedModelId());
  const batchSize = options.batchSize ?? 16;
  const { pipeline, env } = await loadTransformers();
  // Keep weights in the repo, not in node_modules, so `npm ci` does not
  // throw away a 2 GB download.
  env.cacheDir = options.cacheDir ?? process.env.EMBED_CACHE_DIR ?? path.join(process.cwd(), ".models");
  const extractor = await pipeline("feature-extraction", spec.onnxRepo, { dtype: "fp32" });

  return {
    model: spec.id,
    dim: spec.dim,
    maxInputTokens: spec.maxInputTokens,
    async embed(texts: string[], kind: EmbedKind = "passage"): Promise<number[][]> {
      const out: number[][] = [];
      for (let i = 0; i < texts.length; i += batchSize) {
        const batch = texts.slice(i, i + batchSize).map((t) => spec.prefix[kind] + t);
        const result = await extractor(batch, { pooling: spec.pooling, normalize: true });
        const rows = result.tolist();
        for (const row of rows) {
          if (row.length !== spec.dim) {
            throw new EmbedderUnavailableError(
              `${spec.id} returned ${row.length} dimensions, expected ${spec.dim}.`,
            );
          }
          out.push(row);
        }
        options.onProgress?.(Math.min(i + batchSize, texts.length), texts.length);
      }
      return out;
    },
  };
}

/** Cosine similarity for two normalised vectors. Used by the evals. */
export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}
