import { flushSync } from 'react-dom';
import type { createBrowserRouter } from 'react-router';
import {
  resolveMobilePageTransition,
  type MobilePageTransition,
} from '@/mobile/services/routes/mobilePageTransition';

type BrowserDataRouter = ReturnType<typeof createBrowserRouter>;
type BrowserRouterSubscriber = Parameters<BrowserDataRouter['subscribe']>[0];

interface ActiveTransitionRun {
  transition?: ViewTransition;
  superseded: boolean;
}

function readHistoryIndex(): number | undefined {
  const idx: unknown = window.history.state?.idx;
  return typeof idx === 'number' ? idx : undefined;
}

function hasRenderedMobilePage(): boolean {
  return document.querySelector('.m-page, .m-reader-page') !== null;
}

function canAnimatePageTransition(direction: MobilePageTransition): boolean {
  return (
    direction !== 'none' &&
    document.visibilityState !== 'hidden' &&
    typeof document.startViewTransition === 'function' &&
    document.documentElement.dataset.theme !== 'eink' &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * 用 View Transition 包裹移动端路由状态提交，按方向在 html 上标注 data-page-transition，
 * 使链接点击、编程式跳转与系统/手势返回统一具备页面推入和返回动画。
 */
export function withMobilePageTransition(router: BrowserDataRouter): BrowserDataRouter {
  const listeners = new Set<BrowserRouterSubscriber>();
  let currentState = router.state;
  let previousPathname = router.state.location.pathname;
  let previousHistoryIndex = readHistoryIndex();
  let activeRun: ActiveTransitionRun | undefined;

  const cancelActiveTransition = () => {
    if (!activeRun) return;
    const previous = activeRun;
    activeRun = undefined;
    previous.superseded = true;
    delete document.documentElement.dataset.pageTransition;
    previous.transition?.skipTransition();
  };

  router.subscribe((nextState, opts) => {
    const nextPathname = nextState.location.pathname;
    const nextHistoryIndex = readHistoryIndex();
    const direction = resolveMobilePageTransition({
      fromPathname: previousPathname,
      toPathname: nextPathname,
      historyAction: nextState.historyAction,
      fromHistoryIndex: previousHistoryIndex,
      toHistoryIndex: nextHistoryIndex,
      hasRenderedPage: hasRenderedMobilePage(),
    });
    previousPathname = nextPathname;
    previousHistoryIndex = nextHistoryIndex;

    const commit = () => {
      currentState = nextState;
      const sanitizedOpts = { ...opts, viewTransitionOpts: undefined };
      for (const listener of listeners) {
        listener(nextState, sanitizedOpts);
      }
    };

    cancelActiveTransition();
    if (!canAnimatePageTransition(direction)) {
      commit();
      return;
    }

    const root = document.documentElement;
    root.dataset.pageTransition = direction;
    let committed = false;
    const run: ActiveTransitionRun = { superseded: false };
    try {
      const transition = document.startViewTransition(() => {
        if (run.superseded) return;
        committed = true;
        flushSync(commit);
      });
      run.transition = transition;
      activeRun = run;
      void transition.ready.catch(() => undefined);
      void transition.finished
        .catch(() => undefined)
        .finally(() => {
          if (activeRun === run) {
            activeRun = undefined;
            if (root.dataset.pageTransition === direction) {
              delete root.dataset.pageTransition;
            }
          }
        });
    } catch {
      if (root.dataset.pageTransition === direction) {
        delete root.dataset.pageTransition;
      }
      if (!committed) commit();
    }
  });

  return {
    ...router,
    get state() {
      return currentState;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
