/**
 * Manual smoke-test helper for FB-01 DoD:
 *   npx ts-node scripts/test-facebook-publish.ts text
 *   npx ts-node scripts/test-facebook-publish.ts single
 *   npx ts-node scripts/test-facebook-publish.ts multi
 *
 * Reads FB_PAGE_ID and FB_PAGE_ACCESS_TOKEN from backend/.env (never logs the token).
 */
import 'dotenv/config';
import { FacebookPublisher } from '../src/publications/facebook.publisher';

const SAMPLE_IMAGES = [
  {
    url: 'https://picsum.photos/seed/mezon-fb-1/800/600.jpg',
    mime_type: 'image/jpeg',
    filename: 'sample-1.jpg',
  },
  {
    url: 'https://picsum.photos/seed/mezon-fb-2/800/600.jpg',
    mime_type: 'image/jpeg',
    filename: 'sample-2.jpg',
  },
  {
    url: 'https://picsum.photos/seed/mezon-fb-3/800/600.jpg',
    mime_type: 'image/jpeg',
    filename: 'sample-3.jpg',
  },
];

async function main() {
  const mode = (process.argv[2] || 'text').toLowerCase();
  const pageId = process.env.FB_PAGE_ID?.trim();
  const accessToken = process.env.FB_PAGE_ACCESS_TOKEN?.trim();

  if (!pageId || !accessToken) {
    console.error('Missing FB_PAGE_ID or FB_PAGE_ACCESS_TOKEN in environment.');
    process.exit(1);
  }

  const publisher = new FacebookPublisher();
  const stamp = new Date().toISOString();

  const attachments =
    mode === 'single'
      ? SAMPLE_IMAGES.slice(0, 1)
      : mode === 'multi'
        ? SAMPLE_IMAGES
        : [];

  const result = await publisher.publish({
    postId: `smoke-${mode}-${Date.now()}`,
    content: `[FB-01 Smoke Test - ${mode}] Đồng bộ từ Mezon (${stamp})`,
    includeUrl: false,
    customUrl: null,
    attachments,
    accessToken,
    externalAccountId: pageId,
  });

  console.log('Published successfully:', result);
}

main().catch((err) => {
  console.error('Publish failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
