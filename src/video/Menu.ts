/** Keep the studio off the chat startup path. It has no task service or API client. */
export function mountVideoStudio() {
  const anchor = document.getElementById('open-dashboard');
  if (!anchor || document.getElementById('open-video-studio')) return;
  const button = document.createElement('button');
  button.id = 'open-video-studio';
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'dialog');
  button.style.cssText = 'display:flex;align-items:center;gap:9px;padding:9px 10px;font-size:13px;font-weight:600';
  button.innerHTML = `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#a4482c"
    stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><rect x="3" y="8" width="18" height="13" rx="2"/>
    <path d="m3 8-.6-3.5 17.5-3L21 5 3 8m4-4 3 3m3-4 3 3M10 12l5 2.5-5 2.5z"/></svg>영상 제작`;
  button.onclick = async () => {
    if (button.disabled) return;
    button.disabled = true;
    try {
      const studio = await import('./Studio');
      button.disabled = false;
      button.focus();
      studio.openStudio();
    } catch {
      button.disabled = false;
      window.alert('영상 제작 화면을 열지 못했습니다. 파일을 확인한 후 다시 시도하세요.');
    }
  };
  anchor.before(button);
}
