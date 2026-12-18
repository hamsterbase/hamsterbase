import { BookOpen } from 'lucide-react';
import './ebookCover.css';

const TONE_COUNT = 6;
const LARGE_COVER_MIN_WIDTH = 80;
const LEADING_TAG_RE =
  /^(?:(?:\[[^\]\r\n]{1,16}\]|【[^】\r\n]{1,16}】|\([^)\r\n]{1,16}\)|（[^）\r\n]{1,16}）)\s*)+/;
const LEADING_PUNCT_RE = /^[\s《》「」『』“”"'‘’()（）[\]【】<>·•\-—–_.,:;!?/\\|]+/;
const CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const STOP_WORDS = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'on', 'to', 'for']);

function coverToneIndex(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % TONE_COUNT;
}

function stripLeadingNoise(raw: string): string {
  const trimmed = raw.trim();
  const withoutTag = trimmed.replace(LEADING_TAG_RE, '').trim();
  const candidate = withoutTag || trimmed;
  return candidate.replace(LEADING_PUNCT_RE, '').trim();
}

function coverMonogram(title: string): string | undefined {
  const cleaned = stripLeadingNoise(title);
  if (!cleaned) return undefined;

  const first = Array.from(cleaned)[0];
  if (first && CJK_RE.test(first)) return first;

  const words = cleaned.match(/[\p{L}\p{N}]+/gu);
  const [leadingWord] = words ?? [];
  if (!leadingWord) return undefined;
  if (CJK_RE.test(leadingWord)) return Array.from(leadingWord)[0];

  const primary =
    words && words.length > 1 && STOP_WORDS.has(leadingWord.toLowerCase()) ? words.slice(1) : words;
  const [firstWord, ...rest] = primary ?? [];
  if (!firstWord) return undefined;

  const secondWord = rest.find((word) => !STOP_WORDS.has(word.toLowerCase())) ?? rest[0];
  if (secondWord) {
    return `${Array.from(firstWord)[0] ?? ''}${Array.from(secondWord)[0] ?? ''}`.toUpperCase();
  }

  const single = Array.from(firstWord);
  if (/^\d+$/.test(firstWord)) return single.slice(0, 2).join('');
  return single[0]?.toUpperCase();
}

export function EbookCover({
  url,
  title,
  width,
  seed,
  author,
  fileType,
}: {
  readonly url?: string;
  readonly title: string;
  readonly width: number;
  readonly seed?: string;
  readonly author?: string;
  readonly fileType?: string;
}) {
  const isLarge = width >= LARGE_COVER_MIN_WIDTH;
  const tone = coverToneIndex(seed || title);
  const monogram = isLarge ? undefined : coverMonogram(title);

  return (
    <span
      className="hb-ebook-cover"
      data-size={isLarge ? 'lg' : 'sm'}
      style={{
        width,
        height: Math.round(width * 1.5),
        fontSize: isLarge ? width / 5.2 : width / 4.5,
      }}
      aria-hidden
    >
      {url ? (
        <img src={url} alt="" draggable={false} decoding="async" />
      ) : (
        <span className="hb-ebook-cover-placeholder" data-tone={tone}>
          <span className="hb-ebook-cover-band" />
          {isLarge ? (
            <>
              <span className="hb-ebook-cover-title">{title}</span>
              {author || fileType ? (
                <span className="hb-ebook-cover-foot">
                  <span className="hb-ebook-cover-author">{author ?? ''}</span>
                  {fileType ? <span className="hb-ebook-cover-format">{fileType}</span> : null}
                </span>
              ) : null}
            </>
          ) : monogram ? (
            <span className="hb-ebook-cover-monogram">{monogram}</span>
          ) : (
            <BookOpen className="hb-ebook-cover-fallback-icon" strokeWidth={1.6} />
          )}
        </span>
      )}
    </span>
  );
}
