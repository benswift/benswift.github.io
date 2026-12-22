import fs from "node:fs";
import {
  Client,
  currentDatetimeString,
  isLexMap,
  isNsidString,
  type NsidString,
  type TypedLexMap,
  XrpcResponseError,
} from "@atproto/lex";
import { PasswordSession } from "@atproto/lex-password-session";
import { app } from "@bsky/sdk/lexicons";
import { RichText } from "@bsky/sdk/richtext";
import sharp from "sharp";
import { deterministicTid } from "./posts.ts";

/** A record's AT-URI paired with the CID of its exact contents. */
export interface StrongRef {
  uri: string;
  cid: string;
}

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

/** Simplified theme readers use to render the publication (site.standard.theme.basic). */
export interface BasicTheme {
  background: RgbColor;
  foreground: RgbColor;
  accent: RgbColor;
  accentForeground: RgbColor;
}

export interface PublicationRecord {
  url: string;
  name: string;
  description: string;
  /** Square source image (at least 256x256) uploaded as the publication icon blob. */
  iconPath?: string;
  basicTheme?: BasicTheme;
  /** Opt in to reader discovery surfaces (Leaflet discover, trending feeds, etc.). */
  showInDiscover?: boolean;
}

export interface DocumentRecord {
  title: string;
  site: string;
  path: string;
  textContent: string;
  publishedAt: string;
  description: string;
  tags?: string[];
  /** Strong reference to the Bluesky post that announces this document. */
  bskyPostRef?: StrongRef;
  /** Uploaded image blob used by readers as the document thumbnail/cover. */
  coverImage?: unknown;
  /** Timestamp of the most recent edit; only set once a published post changes. */
  updatedAt?: string;
}

export interface SkeetInput {
  /** Post text, kept within Bluesky's 300-grapheme limit by the caller. */
  text: string;
  /** Canonical URL for the link-card embed. */
  url: string;
  /** Link-card title. */
  title: string;
  /** Link-card description (required by app.bsky.embed.external). */
  description: string;
  /** Uploaded image blob for the card thumbnail. */
  thumb?: unknown;
  /**
   * StrongRefs to the site.standard records backing this link, so Bluesky can
   * hydrate an enhanced card from them instead of recrawling the page.
   */
  associatedRefs?: StrongRef[];
}

export interface SkeetResult {
  uri: string;
  cid: string;
}

export interface RecommendEntry {
  rkey: string;
  /** AT-URI of the recommended site.standard.document. */
  document: string;
}

export interface AtprotoClient {
  did: string;
  /**
   * Convert a local image (AVIF/PNG/JPEG) to a 1200x630 JPEG and upload it,
   * returning the blob ref, or undefined when the source file is missing.
   */
  uploadImage(sourcePath: string): Promise<unknown>;
  ensurePublication(pub: PublicationRecord): Promise<StrongRef>;
  putDocument(rkey: string, doc: DocumentRecord): Promise<StrongRef>;
  /** The live record's `updatedAt`, or undefined when it has none or doesn't exist. */
  getUpdatedAt(rkey: string): Promise<string | undefined>;
  /** Delete a document record; a no-op when it doesn't exist. */
  deleteDocument(rkey: string): Promise<void>;
  createSkeet(input: SkeetInput): Promise<SkeetResult>;
  listRecommends(): Promise<RecommendEntry[]>;
  createRecommend(documentUri: string): Promise<void>;
  deleteRecommend(rkey: string): Promise<void>;
}

/** Tag each colour with the lexicon type readers expect (matches records in the wild). */
function themeColor(c: RgbColor) {
  return { $type: "site.standard.theme.color#rgb", r: c.r, g: c.g, b: c.b };
}

export function buildPublicationRecord(
  pub: PublicationRecord,
  iconBlob?: unknown,
): Record<string, unknown> {
  const record: Record<string, unknown> = {
    $type: "site.standard.publication",
    url: pub.url,
    name: pub.name,
    description: pub.description,
  };
  if (iconBlob) {
    record.icon = iconBlob;
  }
  if (pub.basicTheme) {
    record.basicTheme = {
      $type: "site.standard.theme.basic",
      background: themeColor(pub.basicTheme.background),
      foreground: themeColor(pub.basicTheme.foreground),
      accent: themeColor(pub.basicTheme.accent),
      accentForeground: themeColor(pub.basicTheme.accentForeground),
    };
  }
  if (pub.showInDiscover !== undefined) {
    record.preferences = { showInDiscover: pub.showInDiscover };
  }
  return record;
}

export function buildDocumentRecord(doc: DocumentRecord): Record<string, unknown> {
  const record: Record<string, unknown> = {
    $type: "site.standard.document",
    title: doc.title,
    site: doc.site,
    path: doc.path,
    textContent: doc.textContent,
    publishedAt: doc.publishedAt,
    description: doc.description,
  };
  if (doc.tags?.length) {
    record.tags = doc.tags;
  }
  if (doc.coverImage) {
    record.coverImage = doc.coverImage;
  }
  if (doc.updatedAt) {
    record.updatedAt = doc.updatedAt;
  }
  if (doc.bskyPostRef) {
    record.bskyPostRef = { uri: doc.bskyPostRef.uri, cid: doc.bskyPostRef.cid };
  }
  return record;
}

const DOCUMENT_COLLECTION = "site.standard.document";
const RECOMMEND_COLLECTION = "site.standard.graph.recommend";

/**
 * The lexicon requires TID rkeys, so the publication gets a fixed TID seeded
 * from its first publish date rather than the old `self`.
 */
export const PUBLICATION_RKEY = deterministicTid("2026-02-19", "site.standard.publication");

/** Log in with the ATP_IDENTIFIER and ATP_APP_PASSWORD credentials from the environment. */
export async function login(service: string): Promise<Client> {
  const identifier = process.env.ATP_IDENTIFIER;
  const password = process.env.ATP_APP_PASSWORD;
  if (!identifier || !password) {
    throw new Error("ATP_IDENTIFIER and ATP_APP_PASSWORD required — run via 'mise exec --'");
  }
  return new Client(await PasswordSession.login({ service, identifier, password }));
}

function isRecord(value: Record<string, unknown>): value is TypedLexMap<NsidString> {
  return isLexMap(value) && typeof value.$type === "string" && isNsidString(value.$type);
}

/** Write a record at a fixed key, replacing any that's there. */
export async function putRecord(
  client: Client,
  rkey: string,
  record: Record<string, unknown>,
): Promise<StrongRef> {
  if (!isRecord(record)) throw new Error(`Not a valid atproto record: ${rkey}`);
  const { body } = await client.putRecord(record, rkey);
  return { uri: body.uri, cid: body.cid };
}

export function createAtprotoClient(client: Client): AtprotoClient {
  const uploadBlob = async (image: Buffer, encoding: "image/jpeg" | "image/png") =>
    (await client.uploadBlob(new Uint8Array(image), { encoding })).body.blob;

  return {
    did: client.assertDid,

    async uploadImage(sourcePath: string): Promise<unknown> {
      if (!fs.existsSync(sourcePath)) return undefined;
      const jpeg = await sharp(sourcePath)
        .resize(1200, 630, { fit: "cover" })
        .jpeg({ quality: 80 })
        .toBuffer();
      return uploadBlob(jpeg, "image/jpeg");
    },

    async ensurePublication(pub: PublicationRecord): Promise<StrongRef> {
      let iconBlob: unknown;
      if (pub.iconPath && fs.existsSync(pub.iconPath)) {
        const png = await sharp(pub.iconPath).resize(512, 512, { fit: "cover" }).png().toBuffer();
        iconBlob = await uploadBlob(png, "image/png");
      }
      return putRecord(client, PUBLICATION_RKEY, buildPublicationRecord(pub, iconBlob));
    },

    putDocument(rkey: string, doc: DocumentRecord): Promise<StrongRef> {
      return putRecord(client, rkey, buildDocumentRecord(doc));
    },

    async getUpdatedAt(rkey: string): Promise<string | undefined> {
      try {
        const { body } = await client.getRecord(DOCUMENT_COLLECTION, rkey);
        return (body.value as { updatedAt?: string }).updatedAt;
      } catch (error) {
        if (error instanceof XrpcResponseError && error.error === "RecordNotFound") {
          return undefined;
        }
        throw error;
      }
    },

    async deleteDocument(rkey: string): Promise<void> {
      await client.deleteRecord(DOCUMENT_COLLECTION, rkey);
    },

    async createSkeet(input: SkeetInput): Promise<SkeetResult> {
      const rt = await RichText.resolve(input.text, { resolver: client });
      // $parse checks the post against its lexicon before anything is sent.
      const record = app.bsky.feed.post.$parse({
        $type: app.bsky.feed.post.$type,
        text: rt.text,
        ...(rt.facets && { facets: rt.facets }),
        langs: ["en"],
        embed: {
          $type: app.bsky.embed.external.$type,
          external: {
            uri: input.url,
            title: input.title,
            description: input.description,
            ...(input.thumb !== undefined && { thumb: input.thumb }),
            ...(input.associatedRefs?.length && { associatedRefs: input.associatedRefs }),
          },
        },
        createdAt: currentDatetimeString(),
      });
      const { body } = await client.createRecord(record);
      return { uri: body.uri, cid: body.cid };
    },

    async listRecommends(): Promise<RecommendEntry[]> {
      const entries: RecommendEntry[] = [];
      let cursor: string | undefined;
      do {
        const { body } = await client.listRecords(RECOMMEND_COLLECTION, { limit: 100, cursor });
        for (const record of body.records) {
          const rkey = record.uri.split("/").at(-1)!;
          const { document } = record.value as { document?: string };
          if (document) entries.push({ rkey, document });
        }
        cursor = body.cursor;
      } while (cursor);
      return entries;
    },

    async createRecommend(documentUri: string): Promise<void> {
      await client.createRecord({
        $type: RECOMMEND_COLLECTION,
        document: documentUri,
        createdAt: currentDatetimeString(),
      });
    },

    async deleteRecommend(rkey: string): Promise<void> {
      await client.deleteRecord(RECOMMEND_COLLECTION, rkey);
    },
  };
}
