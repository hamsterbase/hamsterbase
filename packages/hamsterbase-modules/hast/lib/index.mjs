export { enableLivePhotos } from './chunks/9b3afe33d4bff19b.mjs';

const parseWebpage = async (...args) =>
  (await import('./parse.mjs')).parseWebpage(...args);
const render = async (...args) =>
  (await import('./render.mjs')).render(...args);

export { parseWebpage, render };
