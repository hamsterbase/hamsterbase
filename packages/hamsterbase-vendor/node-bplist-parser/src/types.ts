export interface PropertyListHeader {
  identifier: string;
  version: string;
}

export interface PropertyListTrailer {
  offsetSize: number;
  objectRefSize: number;
  numObjects: number;
  topObject: number;
  offsetTableOffset: number;
}

export type PropertyListOffsetTable = number[];

export type ObjectMeta = {
  objectOffset: number;
  objectType: number;
  objectInfo: number;
};

export interface IWebArchiveResource {
  WebResourceURL: string;
  WebResourceMIMEType: string;
  WebResourceData: ArrayBuffer;
  WebResourceResponse: ArrayBuffer;
}

export interface ParsedWebArchive {
  WebSubresources?: IWebArchiveResource[];
  WebMainResource: {
    WebResourceURL: string;
    WebResourceFrameName: string;
    WebResourceData: ArrayBuffer;
    /**
     * text/html
     */
    WebResourceMIMEType: string;
    /**
     * UTF-8
     */
    WebResourceTextEncodingName: string;
  };
}
