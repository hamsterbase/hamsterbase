import {
  IWebpageInteractionService,
  type WebpageInteractionService,
} from '@/library/services/webpage-interaction/webpageInteractionService';

/** 首屏前创建浏览与联动 service，使路由同步不在渲染期间发生。 */
export class WebpageInteractionContribution {
  constructor(@IWebpageInteractionService _interactionService: WebpageInteractionService) {}
}
