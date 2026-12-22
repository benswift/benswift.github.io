import path from "node:path";
import fs from "node:fs";
import {
  discoverPosts,
  pathToRkey,
  pathToSlugKey,
  type PostData,
  RECORD_VERSION,
} from "./lib/posts.ts";
import { type AtprotoState, readState, writeState } from "./lib/state.ts";
import {
  isSyndicated,
  readSyndication,
  syndicationRef,
  writeSyndication,
} from "./lib/syndication.ts";
import { diffRecommends, readRecommendations } from "./lib/recommendations.ts";
import { type AtprotoClient, type BasicTheme, createClient } from "./lib/atproto.ts";

export interface PublishConfig {
  blogDir: string;
  statePath: string;
  wellKnownDir: string;
  siteUrl: string;
  siteName: string;
  siteDescription: string;
  /** When true, announce eligible new posts to Bluesky. */
  crossPost: boolean;
  syndicationPath: string;
  heroesDir: string;
  defaultOgPath: string;
  /** Square publication icon source; skipped when the file is missing. */
  iconPath: string;
  basicTheme: BasicTheme;
  /** Curated recommendations config; sync is skipped when the file is missing. */
  recommendationsPath: string;
}

const defaultConfig: PublishConfig = {
  blogDir: path.resolve(import.meta.dirname, "..", "src/content/blog"),
  statePath: path.resolve(import.meta.dirname, "..", "atproto-state.json"),
  wellKnownDir: path.resolve(import.meta.dirname, "..", "public", ".well-known"),
  siteUrl: "https://benswift.me",
  siteName: "benswift.me",
  siteDescription: "Ben Swift — researcher, educator, artist, developer",
  crossPost: process.env.BLUESKY_CROSSPOST === "1",
  syndicationPath: path.resolve(import.meta.dirname, "..", "atproto-syndication.json"),
  heroesDir: path.resolve(import.meta.dirname, "..", "src/assets/heroes"),
  defaultOgPath: path.resolve(import.meta.dirname, "..", "src/assets/og-default.avif"),
  iconPath: path.resolve(import.meta.dirname, "..", "src/assets/publication-icon.png"),
  // sRGB values of global.css's --background-color, --text-color and --accent
  // under the site's default ink, --ink-plum (also the icon's colour).
  basicTheme: {
    background: { r: 253, g: 249, b: 253 },
    foreground: { r: 51, g: 18, b: 53 },
    accent: { r: 122, g: 20, b: 129 },
    accentForeground: { r: 255, g: 255, b: 255 },
  },
  recommendationsPath: path.resolve(import.meta.dirname, "..", "atproto-recommendations.json"),
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Bluesky posts cap at 300 graphemes; descriptions are short, but guard anyway. */
function skeetText(text: string): string {
  return text.length <= 300 ? text : text.slice(0, 297) + "…";
}

/**
 * Cover/thumbnail source, chosen as the post's page chooses its OG image: the
 * post's `image`, then its generated hero, then the default OG image.
 */
function resolveCoverPath(config: PublishConfig, post: PostData): string {
  if (post.image) return post.image;
  const hero = path.join(config.heroesDir, `${pathToSlugKey(post.path)}.avif`);
  return fs.existsSync(hero) ? hero : config.defaultOgPath;
}

async function syncRecommends(client: AtprotoClient, config: PublishConfig) {
  const desired = readRecommendations(config.recommendationsPath);
  if (desired === null) return;

  const existing = await client.listRecommends();
  const { toCreate, toDelete } = diffRecommends(existing, desired);
  for (const uri of toCreate) {
    await client.createRecommend(uri);
    console.log(`  recommend: created for ${uri}`);
  }
  for (const rkey of toDelete) {
    await client.deleteRecommend(rkey);
    console.log(`  recommend: deleted ${rkey}`);
  }
  if (toCreate.length || toDelete.length) {
    console.log(`recommends: ${toCreate.length} created, ${toDelete.length} deleted`);
  }
}

export async function publish(client: AtprotoClient, config: PublishConfig = defaultConfig) {
  const state = readState(config.statePath);
  const oldHashes = state?.contentHashes ?? {};
  const syndication = readSyndication(config.syndicationPath);

  const pubRef = await client.ensurePublication({
    url: config.siteUrl,
    name: config.siteName,
    description: config.siteDescription,
    iconPath: config.iconPath,
    basicTheme: config.basicTheme,
    showInDiscover: true,
  });
  const pubAtUri = pubRef.uri;

  fs.mkdirSync(config.wellKnownDir, { recursive: true });
  fs.writeFileSync(path.join(config.wellKnownDir, "site.standard.publication"), pubAtUri + "\n");

  const posts = discoverPosts(config.blogDir);
  // Every record would look like a leftover to delete.
  if (posts.length === 0) throw new Error(`No posts found in ${config.blogDir}`);
  const rebuild = state?.recordVersion !== RECORD_VERSION;
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  let crossPosted = 0;
  let crossPostFailed = 0;

  for (const post of posts) {
    const rkey = pathToRkey(post.path);
    const contentChanged = oldHashes[post.path] !== post.contentHash;
    const isNew = !(post.path in oldHashes);
    const eligible = config.crossPost && post.crosspost && !isSyndicated(syndication, post.path);

    if (!contentChanged && !eligible && !rebuild) {
      unchanged++;
      continue;
    }

    const coverImage = await client.uploadImage(resolveCoverPath(config, post));
    const doc = {
      title: post.title,
      site: pubAtUri,
      // The trailing slash makes site url + path the page's real URL.
      path: `${post.path}/`,
      textContent: post.textContent,
      publishedAt: `${post.date}T00:00:00.000Z`,
      description: post.description,
      tags: post.tags.length ? post.tags : undefined,
      coverImage,
      // Only stamp an edit time for real content changes to already-published
      // posts; backfills keep whatever edit time the record already has.
      updatedAt:
        contentChanged && !isNew ? new Date().toISOString() : await client.getUpdatedAt(rkey),
      // Preserve any existing announcement so editing a cross-posted post keeps the link.
      bskyPostRef: syndicationRef(syndication, post.path),
    };

    // Write the document before the skeet so the announcement can carry
    // strongRefs to the records backing it (Bluesky's enhanced link cards).
    const docRef = await client.putDocument(rkey, doc);

    if (eligible) {
      try {
        const skeet = await client.createSkeet({
          // The card already carries the title; lead with the post's description
          // so the skeet text isn't just a repeat of the card headline.
          text: skeetText(post.description || post.title),
          url: `${config.siteUrl}${post.path}/`,
          title: post.title,
          description: post.description || post.title,
          thumb: coverImage,
          associatedRefs: [docRef, pubRef],
        });
        syndication.posts[post.path] = {
          uri: skeet.uri,
          cid: skeet.cid,
          syndicatedAt: new Date().toISOString(),
        };
        // Saved straight away: if a later step fails, an unrecorded
        // announcement would be sent again on the next run.
        writeSyndication(config.syndicationPath, syndication);
        // Re-put with the announcement ref so the document links back to the skeet.
        await client.putDocument(rkey, { ...doc, bskyPostRef: { uri: skeet.uri, cid: skeet.cid } });
        crossPosted++;
        console.log(`  bluesky: cross-posted ${post.path} -> ${skeet.uri}`);
      } catch (error) {
        crossPostFailed++;
        console.error(
          `  bluesky: cross-post failed for ${post.path}:`,
          error instanceof Error ? error.message : error,
        );
      }
    }

    if (contentChanged) {
      if (isNew) created++;
      else updated++;
    }

    await sleep(100);
  }

  // Posts that were deleted, unpublished or renamed since the last run.
  const livePaths = new Set(posts.map((p) => p.path));
  const removed = Object.keys(oldHashes).filter((p) => !livePaths.has(p));
  for (const postPath of removed) {
    await client.deleteDocument(pathToRkey(postPath));
    console.log(`  document: deleted ${postPath}`);
  }

  await syncRecommends(client, config);

  const newState: AtprotoState = {
    did: client.did,
    publicationAtUri: pubAtUri,
    recordVersion: RECORD_VERSION,
    contentHashes: Object.fromEntries(posts.map((p) => [p.path, p.contentHash])),
  };
  writeState(config.statePath, newState);

  const bluesky = config.crossPost
    ? `; bluesky: ${crossPosted} cross-posted${crossPostFailed ? `, ${crossPostFailed} failed` : ""}`
    : "";
  console.log(
    `atproto publish: ${created} new, ${updated} updated, ${unchanged} unchanged, ${removed.length} deleted${bluesky}`,
  );
}

async function main() {
  const identifier = process.env.ATP_IDENTIFIER;
  const password = process.env.ATP_APP_PASSWORD;
  if (!identifier || !password) {
    throw new Error("ATP_IDENTIFIER and ATP_APP_PASSWORD env vars required");
  }

  const client = await createClient("https://bsky.social", identifier, password);
  await publish(client);
}

if (process.env.NODE_ENV !== "test" && !process.env.VITEST) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
