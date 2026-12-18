function playFromPoster(event) {
  const video = event.composedPath()[0];
  if (
    (video == null ? void 0 : video.localName) !== 'video' ||
    !video.closest('.rich-text-live-photo') ||
    !video.paused ||
    (video.played.length && !video.ended)
  )
    return;
  event.preventDefault();
  void video.play().catch(() => {});
}
function enableLivePhotos(root) {
  root.addEventListener('click', playFromPoster);
}

export { enableLivePhotos };
