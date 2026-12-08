export declare const VERSION: string;
export declare const DEFAULT_BASE_URL: string;

/** The API said no. */
export declare class WikiVectorsError extends Error {
  status: number;
  code: string;
  /** The API's own message, without status and code. */
  detail: string;
  requestId?: string;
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

export interface ClientOptions {
  /** Defaults to the WIKIVECTORS_KEY environment variable. */
  apiKey?: string;
  baseUrl?: string;
  /** Milliseconds per call. Default 30000. */
  timeout?: number;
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
  }): Promise<Passage[]>;
  /** A short answer that cites its paragraphs, or answered: false (POST /v1/answer). */
  answer(query: string, options?: { options?: Json }): Promise<Json>;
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
