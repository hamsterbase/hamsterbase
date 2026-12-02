import { ReadonlyHtmlElement } from '../../html-element/index.js';
export interface Time {
    timeString: string;
    timestamp?: number;
}
export interface HtmlContent {
    html: ReadonlyHtmlElement;
}
export interface Author {
    name: string;
    email?: string;
    url?: string;
    avatarUrl?: string;
}
export interface Tag {
    label: string;
    uri?: string;
    count?: number;
}
export interface ArticleSupplement<T = HtmlContent> {
    title?: string;
    date?: Time;
    content: T;
}
export interface Article<T = HtmlContent> {
    title: string;
    content: T;
    author?: Author | Author[];
    date?: Time;
    tags?: Tag[];
    pageUrl?: string;
    headerImage?: string;
    supplements?: ArticleSupplement<T>[];
}
export interface VideoSource {
    url: string;
    mimeType?: string;
}
export interface Video<T = HtmlContent> {
    title: string;
    pageUrl: string;
    author?: Author | Author[];
    date?: Time;
    tags?: Tag[];
    description?: T;
    posterUrl?: string;
    durationSeconds?: number;
    embedUrl?: string;
    sources?: VideoSource[];
}
export interface Post<T = HtmlContent> {
    pageUrl?: string;
    author?: Author;
    date?: Time;
    content: T;
    children?: Post<T>[];
}
export interface Discussion<T> {
    pageUrl?: string;
    title?: string;
    posts: Post<T>[];
    pageNumber?: number;
}
export interface WebpageDocument<T = HtmlContent> {
    article?: Article<T>;
    video?: Video<T>;
    discussion?: Discussion<T>;
}
