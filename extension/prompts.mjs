export const sites = {
  origins: ["https://leetcode.com/*", "https://www.leetcode.com/*"],
};
export function submission(url) {
  if (!url) return null;
  const match = url.match(
    /^https:\/\/(?:www\.)?leetcode\.com\/problems\/([\w-]+)\/submissions\/(\d+)\/?(?:[?#].*)?$/i,
  );
  return match ? { slug: match[1], id: match[2] } : null;
}
