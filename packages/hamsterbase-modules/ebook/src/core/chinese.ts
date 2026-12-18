import type { chineseData } from '../client/chinese-data.js';

// A few common ambiguous characters can be resolved from one neighbour.
// Each row is [source, replacement, preceding characters, following characters].
function contexts(rows: [string, string, string, string][]) {
  const before = new Map<number, number>(),
    after = new Map<number, number>();
  for (const [source, target, left, right] of rows) {
    const base = source.charCodeAt(0) * 65536;
    for (const c of left)
      before.set(base + c.charCodeAt(0), target.charCodeAt(0));
    for (const c of right)
      after.set(base + c.charCodeAt(0), target.charCodeAt(0));
  }
  return (text: string, i: number) => {
    const base = text.charCodeAt(i) * 65536;
    return (
      before.get(base + text.charCodeAt(i - 1)) ??
      after.get(base + text.charCodeAt(i + 1))
    );
  };
}

// Each entry replaces exactly one BMP character. Never normalize punctuation,
// supplementary characters, variation selectors or other UTF-16 code units.
function replace(
  text: string,
  table: Uint16Array,
  context?: ReturnType<typeof contexts>
) {
  let start = 0,
    out = '';
  for (let i = 0; i < text.length; i++) {
    const source = text.charCodeAt(i);
    const code = context?.(text, i) ?? table[source];
    if (!code || code === source) continue;
    out += text.slice(start, i) + String.fromCharCode(code);
    start = i + 1;
  }
  return start ? out + text.slice(start) : text;
}

export function chineseConverter(data: typeof chineseData) {
  const simplified = new Uint16Array(65536);
  const traditional = new Uint16Array(65536);
  const folded = new Uint16Array(65536);
  // Collapse transitive variants for search only (e.g. 鮎 → 鲇 → 鲶).
  function root(code: number) {
    while (folded[code]) code = folded[code];
    return code;
  }
  function fill(
    pairs: string,
    direction: 'both' | 'traditional' | 'simplified'
  ) {
    for (let i = 0; i < pairs.length; i += 2) {
      const s = pairs.charCodeAt(direction === 'simplified' ? i + 1 : i);
      const t = pairs.charCodeAt(direction === 'simplified' ? i : i + 1);
      if (direction !== 'traditional') simplified[t] = s;
      if (direction !== 'simplified') traditional[s] = t;
      const a = root(s),
        b = root(t);
      if (a !== b) folded[b] = a;
    }
  }
  fill(data.pairs, 'both');
  fill(data.toSimplified, 'simplified');
  fill(data.toTraditional, 'traditional');
  for (let i = 0x3400; i <= 0x9fff; i++) if (folded[i]) folded[i] = root(i);

  const exceptions = {
    simplified: contexts([['乾', '乾', '康', '坤隆卦元綱']]),
    traditional: contexts([
      [
        '发',
        '髮',
        '头頭理毛剪染假秀洗脱脫短卷鬓鬢',
        '型丝絲梢髻辫辮际際廊夹夾',
      ],
      ['后', '后', '皇太王帝母', '妃羿稷'],
      ['干', '乾', '晒曬饼餅晾烘擦吹风風', '净淨燥杯旱脆湿濕粮糧洗枯涸坤隆'],
      ['干', '干', '若无無', '涉扰擾预預戈支'],
      ['制', '製', '复複定订訂印录錄研', '作造品药藥衣'],
      ['复', '複', '重繁', '杂雜制製数數印合写寫'],
      ['钟', '鐘', '分时時秒闹鬧点點警敲', '表錶声聲楼樓摆擺'],
      ['表', '錶', '手钟鐘怀懷腕秒', '盘盤带帶'],
      ['面', '麵', '拉泡煮吃炒汤湯碗', '粉包条條饼餅馆館团團'],
      ['松', '鬆', '轻輕放宽寬蓬', '开開弛散软軟'],
      ['历', '曆', '日月公农農阴陰阳陽', '法'],
      ['里', '里', '公英千百十万萬邻鄰乡鄉', '程'],
      ['系', '係', '关關', ''],
      ['系', '繫', '联聯维維牵牽', '紧緊带帶'],
      ['台', '颱', '', '风風'],
      ['只', '隻', '一两兩三四五六七八九十每', ''],
      ['签', '簽', '', '名字订訂证證署收约約'],
    ]),
  };
  return {
    fold: (text: string) => replace(text, folded),
    display(text: string, script: 'simplified' | 'traditional') {
      return replace(
        text,
        script === 'simplified' ? simplified : traditional,
        exceptions[script]
      );
    },
  };
}
