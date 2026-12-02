import { basename } from 'node:path';

function escape(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function page(title: string, folder: string, content: string) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · HamsterBase</title><style>
:root { font: 16px/1.5 Inter, system-ui, sans-serif; color-scheme: light dark; }
body { max-width: 40rem; margin: 2rem auto; padding: 0 1rem; }
fieldset { border: 0; padding: 0; margin: 1rem 0; }
label { display: block; margin: .5rem 0; }
input:not([type=checkbox], [type=radio]), textarea { display: block; width: 100%; box-sizing: border-box; padding: .4rem; font: inherit; }
button { margin-top: 1rem; padding: .4rem 1rem; font: inherit; }
code, [data-phrase] { overflow-wrap: anywhere; }
.restore { display: none; }
form:has(input[value=restore]:checked) .restore { display: block; }
</style></head><body><main><h1>${escape(title)}</h1>
<p>目标文件夹　<code>${escape(folder)}</code></p>${content}</main></body></html>`;
}

export function connectionPage(folder: string) {
  return page(
    '配置 S3 资料库',
    folder,
    `<form method="post" action="/setup" autocomplete="off">
<fieldset><legend>资料库</legend>
<label><input name="mode" type="radio" value="create" checked>新建资料库</label>
<label><input name="mode" type="radio" value="restore">从 S3 恢复</label></fieldset>
<label>本次配置口令<input name="token" type="password" required autocomplete="off"></label>
<label>资料库名称<input name="name" value="${escape(basename(folder))}" required></label>
<label class="restore">原资料库的 12 词恢复短语<textarea name="phrase" rows="2" spellcheck="false"></textarea></label>
<label>S3 Endpoint<input name="endpoint" type="url" placeholder="https://s3.example.com" required></label>
<label>Region<input name="region" value="auto" required></label>
<label>Bucket<input name="bucket" required></label>
<label>前缀（可选）<input name="prefix" value="library/"></label>
<label>Access Key ID<input name="accessKeyId" required spellcheck="false"></label>
<label>Secret Access Key<input type="password" name="secretAccessKey" required></label>
<label>Session Token（使用临时 S3 凭据时填写）<input type="password" name="sessionToken"></label>
<label><input type="checkbox" name="forcePathStyle" checked>使用路径式寻址</label>
<button type="submit">验证并继续</button></form>`,
  );
}

export function backupPage(folder: string, phrase: string, confirmation: string) {
  return page(
    '备份恢复短语',
    folder,
    `<form method="post" action="/confirm" autocomplete="off">
<p>将这 12 个词按顺序保存。以后从 S3 恢复这份资料库时需要输入它们。</p>
<p data-phrase>${escape(phrase)}</p>
<input type="hidden" name="confirmation" value="${escape(confirmation)}">
<label><input type="checkbox" name="backedUp" required>我已备份恢复短语</label>
<button type="submit">创建资料库</button></form>`,
  );
}

export function messagePage(folder: string, title: string, message: string, retry = false) {
  return page(
    title,
    folder,
    `<section><p>${escape(message)}</p>${retry ? '<a href="/">返回配置页</a>' : ''}</section>`,
  );
}
