export declare const VERSION: string;
export declare const DEFAULT_BASE_URL: string;

/** The API said no, or no reply came. */
export declare class WikiVectorsError extends Error {
  /** HTTP status; 0 when no reply came (codes cannot_connect, timeout, connection_error). */
  status: number;
  code: string;
  /** The API's own message, without status and code. */
  detail: string;
  requestId?: string;
  /** True when the same call can work later (busy, still reading a page); false when something must change first (key, body, credits). */
  retryable: boolean;
  /** Seconds to wait before trying again, when retryable. */
  retryAfter: number | null;
}

/** One Wikipedia paragraph with its link and revision. Text is CC BY-SA 4.0: show attribution or the link. */
export interface Passage {
  passage_id: number;
  title: string;
  section?: string;
  text: string;
  url: string;
  permalink: string;
  revision_id: number;
  score?: number;
  attribution?: string;
  license?: string;
  [extra: string]: unknown;
}

export type Json = Record<string, any>;

/** tableCsv's result: the CSV text plus the citation the API sends in headers. */
export interface TableCsv {
  csv: string;
  revision_id: number | null;
  permalink: string | null;
  attribution: string | null;
  rows_total: number | null;
  tables_total: number | null;
}

/** One typed question for checks(). */
export interface Check {
  /** Your label, echoed back (letters, digits, _ or -; up to 40). Default check_1, check_2, ... */
  name?: string;
  question: string;
  /** yes_no -> true/false, choice -> one of options, number -> a number, text -> the short answer. */
  type?: "yes_no" | "choice" | "number" | "text";
  /** Only for type choice: 2 to 10 choices. */
  options?: string[];
}

/** One check's result, in the order sent. */
export interface CheckResult {
  name: string;
  question: string;
  type: "yes_no" | "choice" | "number" | "text";
  /** false when the passages don't answer it, the answer doesn't fit the type, or the check failed (not charged). */
  answered: boolean;
  /** true/false, the option (or "None of these"), a number, or the short answer. null when not answered. */
  value: boolean | number | string | null;
  /** The short answer as written, e.g. "8,849 m". */
  answer: string | null;
  /** 1 to 3 sentences with [n] citations. */
  detail: string | null;
  no_answer_reason: string | null;
  /** The passages detail cites; ref is the n in [n]. */
  sources: Array<Passage & { ref: number }>;
}

/** checks()'s result. */
export interface ChecksResponse {
  checks: CheckResult[];
  /** How many checks were answered. */
  answered: number;
  model?: string;
  /** 5 per check that ran. */
  searches_charged: number;
  mode: "hybrid" | "keyword";
  index_synced_at: string | null;
  request_id: string;
}

export interface ClientOptions {
  /** Defaults to the WIKIVECTORS_KEY environment variable. */
  apiKey?: string;
  baseUrl?: string;
  /** Milliseconds per call. Default 30000. */
  timeout?: number;
  /** Retries when we are busy (rate_limited, search_unavailable; waits of 10 s or less). Default 2; 0 turns it off. */
  maxRetries?: number;
}

export declare class WikiVectors {
  constructor(options?: ClientOptions);
  apiKey: string;
  baseUrl: string;
  timeout: number;
  /** Best-matching paragraphs, best first (POST /v1/search). */
  search(query: string, options?: {
    limit?: number;
    /** Only pages Wikipedia edited in the last N days (1 to 36500). */
    maxAgeDays?: number;
    /** Drop matches under this score (0 to 1). */
    minMatch?: number;
    /** Set false to skip neural reranking (~200-400 ms faster) and return hybrid search results directly with match: null (default true). */
    rerank?: boolean;
    /** Set true to keep only the highest-ranked passage per Wikipedia page (default false). */
    onePerPage?: boolean;
    /** Set false for fast mode: skip deep full-page prose scan and cap global extras FTS (default true). */
    deep?: boolean;
    /** Cap total passage text returned across results (200 to 50000 Unicode characters). */
    maxChars?: number;
  }): Promise<Passage[]>;
  /** A short answer that cites its paragraphs, or answered: false (POST /v1/answer). */
  answer(query: string, options?: { options?: Json }): Promise<Json>;
  /** Several typed questions in one call, each a cited answer (POST /v1/answer with checks). Up to 10, 5 searches each. */
  checks(checks: Array<Check | string> | Record<string, string>, options?: { type?: Check["type"] }): Promise<ChecksResponse>;
  /** Pages by title (POST /v1/pages). full: true (1-5 titles) adds sections and every paragraph.
   * asOf: "2020-06-01" or an ISO time (1-5 titles): each page as Wikipedia had it then.
   * pages(null, { wikidataIds: ["Q42"] }) looks pages up by Wikidata item id instead. */
  pages(titles: string | string[] | null | undefined, options?: { full?: boolean; asOf?: string; wikidataIds?: string | string[] }): Promise<Json[]>;
  /** A page's infobox as structured facts (GET /v1/pages/{title}/facts). asOf: the infobox as Wikipedia had it then. */
  facts(title: string, options?: { asOf?: string }): Promise<Json>;
  /** A page's tables as columns and rows (GET /v1/pages/{title}/tables). rows_total shows when a table was cut at 1,000 rows. */
  tables(title: string, options?: { table?: number }): Promise<Json>;
  /** One table as CSV text (format=csv; table 1 unless given), with its citation. Rejects with code "pending" while the page is being read. */
  tableCsv(title: string, options?: { table?: number }): Promise<TableCsv>;
  /** Which page a name means (POST /v1/identify). */
  identify(name: string, options?: { hint?: string; kind?: string }): Promise<Json>;
  /** Pages most like a page or a paragraph (POST /v1/similar). */
  similar(title: string, options?: { limit?: number }): Promise<Json>;
  similar(options: { title: string; limit?: number } | { passageId: number; limit?: number }): Promise<Json>;
  /** Page titles by their start or a pattern (GET /v1/titles). */
  titles(options?: { prefix?: string; pattern?: string; sort?: string; limit?: number; offset?: number }): Promise<Json>;
  /** Recent edits we have loaded (GET /v1/changes). Pass next_after back as after. */
  changes(options?: { pages?: string | string[]; prefix?: string; pattern?: string; since?: string; after?: number; limit?: number }): Promise<Json>;
  /** Get a POST to callbackUrl when a page (or family of pages) changes (POST /v1/watches). */
  watch(options: { callbackUrl: string; page?: string; prefix?: string; pattern?: string }): Promise<Json>;
  /** Your watches (GET /v1/watches). */
  watches(): Promise<Json>;
  /** Stop a watch (DELETE /v1/watches/{id}). */
  unwatch(id: number | string): Promise<Json>;
}

/** Ask a person for a key by email; resolves to the key once they press Approve. */
export declare function requestKey(
  email: string,
  app: string,
  options?: {
    onCode?: (code: string, message: string) => void;
    baseUrl?: string;
    /** Seconds to wait for approval. Default 900. */
    wait?: number;
    timeout?: number;
    sleep?: (seconds: number) => Promise<void>;
  },
): Promise<string>;
