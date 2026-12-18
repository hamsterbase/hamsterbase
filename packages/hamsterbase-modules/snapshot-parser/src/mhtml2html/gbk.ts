import codes from './codes.json';

export function decode(arr: Uint8Array) {
  const arr_index = 0x8140; //33088;

  let str = '';
  for (var n = 0, max = arr.length; n < max; n++) {
    let code = arr[n]!;
    if (code & 0x80) {
      const next = arr[++n];
      // 不完整或未知的双字节字符使用替换字符。
      code = next === undefined ? 0xfffd : (codes[((code << 8) | next) - arr_index] ?? 0xfffd);
    }
    str += String.fromCharCode(code);
  }
  return str;
}
