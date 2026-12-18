export interface IMHtmlMedia {
  type: string;
  charset?: string;
  data: string;
  id?: string;
  encoding?: string;
}

export interface ParsedMHTML {
  frames: {
    [id: string]: IMHtmlMedia;
  };
  media: {
    [url: string]: IMHtmlMedia;
  };
  index: string;
  headers: Record<string, string>;
}
