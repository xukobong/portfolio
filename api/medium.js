// Fetches the Medium RSS feed server-side and returns the latest posts as JSON.
// Vercel's CDN caches the response, so Medium is hit at most about once an hour.

const FEED_URL = "https://medium.com/feed/@xukobong";
const MAX_POSTS = 4;

function decodeEntities(value) {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function tag(item, name) {
  const match = item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  if (!match) return "";
  const raw = match[1].trim();
  const cdata = raw.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  return cdata ? cdata[1] : decodeEntities(raw);
}

function plainText(html) {
  return decodeEntities(html.replace(/<figure[\s\S]*?<\/figure>/gi, " ").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function excerpt(text, limit = 180) {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit).replace(/\s+\S*$/, "")}…`;
}

function httpsUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return "";
    url.search = ""; // drop Medium's ?source= tracking parameter
    return url.href;
  } catch (error) {
    return "";
  }
}

function parseFeed(xml) {
  if (!/<rss[\s>]/i.test(xml)) throw new Error("Not an RSS feed");
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
  return items.slice(0, MAX_POSTS).map((item) => ({
    title: plainText(tag(item, "title")) || "Untitled",
    link: httpsUrl(tag(item, "link")),
    date: tag(item, "pubDate"),
    excerpt: excerpt(plainText(tag(item, "content:encoded") || tag(item, "description")))
  })).filter((post) => post.link);
}

module.exports = async function medium(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") return res.status(405).json({ ok: false, posts: [] });

  try {
    const response = await fetch(FEED_URL, {
      headers: { "User-Agent": "xukobong-portfolio/1.0 (+https://xukobong.vercel.app)" },
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error(`Medium responded ${response.status}`);
    const posts = parseFeed(await response.text());
    res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
    return res.status(200).json({ ok: true, posts });
  } catch (error) {
    // Cache failures briefly so a Medium outage doesn't hammer the function.
    res.setHeader("Cache-Control", "public, s-maxage=300");
    return res.status(502).json({ ok: false, posts: [] });
  }
};

module.exports.parseFeed = parseFeed;
