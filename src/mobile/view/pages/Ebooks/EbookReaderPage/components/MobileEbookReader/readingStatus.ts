import type { MobileHostService } from '@/mobile/services/host/mobileHostService';

async function browserBatteryLevel() {
  const browser = navigator as Navigator & { getBattery?(): Promise<{ level: number }> };
  const battery = await browser.getBattery?.();
  return battery && Math.round(battery.level * 100);
}

export function createReadingStatus(host: MobileHostService) {
  let percent: number | undefined;
  const readBatteryLevel = host.readBatteryLevel ?? browserBatteryLevel;

  function render(slot: HTMLElement) {
    const doc = slot.ownerDocument;
    const now = new Date();
    const time = doc.createElement('time');
    time.textContent =
      String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    slot.replaceChildren(time);
    if (percent === undefined) return;
    const battery = doc.createElement('span');
    battery.className = 'm-book-battery';
    battery.style.setProperty('--battery-level', percent + '%');
    battery.textContent = percent + '%';
    slot.append(battery);
  }

  function watch(style: HTMLStyleElement | null) {
    if (!style) return;
    const doc = style.ownerDocument;
    let timer: number | undefined;
    let revision = 0;
    let active = true;
    const paint = () => {
      const slot = doc.querySelector<HTMLElement>('.m-book-device');
      if (slot) render(slot);
    };
    const refresh = () => {
      window.clearTimeout(timer);
      const request = ++revision;
      if (!active || document.hidden) return;
      paint();
      timer = window.setTimeout(refresh, 60_000 - (Date.now() % 60_000));
      void readBatteryLevel()
        .catch(() => undefined)
        .then((level) => {
          if (request !== revision) return;
          const next =
            level !== undefined && level >= 0 && level <= 100 ? Math.round(level) : undefined;
          if (next === percent) return;
          percent = next;
          paint();
        });
    };
    const subscription = host.onActiveChange?.((value) => {
      active = value;
      refresh();
    });
    document.addEventListener('visibilitychange', refresh);
    refresh();
    return () => {
      revision++;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      subscription?.dispose();
    };
  }
  return { render, watch };
}
