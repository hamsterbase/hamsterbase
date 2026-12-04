export { enableLivePhotos } from './chunks/BhrVnSHc.mjs';

const parseWebpage = async (...args) =>
  (await import('./parse.mjs')).parseWebpage(...args);
const render = async (document) =>
  (await import('./render.mjs')).render(document);

export { parseWebpage, render };
