/** 解析为绝对 HTTP(S) URL，供编辑校验与原链接操作共用。 */
export function parseHttpUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** 编辑输入归一化：对无协议但含明确域名（如 example.com/path 或 localhost）的输入自动补齐 https://。 */
export function normalizeHttpUrlInput(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith('.')) return undefined;
  const direct = parseHttpUrl(trimmed);
  if (direct) return direct;
  // 先检查原始主机与端口，避免 URL 解析器将相对路径或反斜杠解释为主机。
  const authority = trimmed.split(/[/?#]/, 1)[0]!;
  if (/\s/.test(trimmed) || !/^(?:\[[\da-f:.]+\]|[^:@\\]+)(?::\d+)?$/i.test(authority)) {
    return undefined;
  }
  const candidate = parseHttpUrl(`https://${trimmed}`);
  if (!candidate) return undefined;
  const host = new URL(candidate).hostname.replace(/\.$/, '');
  if (host === 'localhost' || host.startsWith('[')) return candidate;
  const labels = host.split('.');
  return labels.length > 1 && labels.every((label) => /^[a-z\d](?:[a-z\d-]*[a-z\d])?$/i.test(label))
    ? candidate
    : undefined;
}

/** 按原始字符串切片拆分协议、主机与路径，保证三段拼接严格等于原值以便突出域名。 */
export function splitUrlForDisplay(
  rawUrl: string,
): { readonly prefix: string; readonly host: string; readonly suffix: string } | undefined {
  const match = /^(https?:\/\/(?:[^/?#]+@)?)([^/?#]+)(.*)$/i.exec(rawUrl);
  if (!match) return undefined;
  return { prefix: match[1]!, host: match[2]!, suffix: match[3]! };
}

/** 系统分享可能在链接前后附上标题和标点，只接受一个 HTTP(S) 网页地址。 */
export function extractWebpageLink(text: string): { url: string; title: string } | undefined {
  const input = text.trim();
  const match = /https?:\/\/[^\s<>"“”《》，。；！、]+/iu.exec(input);
  if (!match) {
    const url = normalizeHttpUrlInput(input);
    return url ? { url, title: '' } : undefined;
  }
  let raw = match[0].replace(/[.,;!）】」』]+$/u, '');
  if (raw.endsWith(')') && raw.split(')').length > raw.split('(').length) raw = raw.slice(0, -1);
  const url = parseHttpUrl(raw);
  if (!url) return undefined;
  const title = (input.slice(0, match.index) + ' ' + input.slice(match.index + match[0].length))
    .replace(/^[\s《【「“(（:：|｜—-]+|[\s》】」”)），。:：|｜—-]+$/gu, '')
    .trim();
  return { url, title };
}
