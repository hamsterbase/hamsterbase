/**
 * mhtml2html
 *
 * @Author : Mayank Sindwani
 * @Date   : 2016-09-05
 * @Description : Converts mhtml to html.
 *
 * Licensed under the MIT License
 * Copyright(c) 2016 Mayank Sindwani
 **/

import * as QuotedPrintable from '@hamsterbase-vendor/quoted-printable';
import { decode } from './gbk';

function asciiToUint8Array(str: string) {
  let chars: number[] = [];
  for (let i = 0; i < str.length; i++) {
    chars.push(str.charCodeAt(i));
  }
  return new Uint8Array(chars);
}

import { IMHtmlMedia, ParsedMHTML } from './types';
// Asserts a condition.
function assert(condition: unknown, error: string): asserts condition {
  if (!condition) {
    throw new Error(error);
  }
}

// Main module.
/**
 * Parse
 *
 * Description: Returns an object representing the mhtml and its resources.
 * @param {mhtml} // The mhtml string.
 * @param {options.htmlOnly} // A flag to determine which parsed object to return.
 * @returns an html document without resources if htmlOnly === true; an MHTML parsed object otherwise.
 */
const parseMhtml = (mhtml: string): ParsedMHTML => {
  const MHTML_FSM = {
    MHTML_HEADERS: 0,
    MTHML_CONTENT: 1,
    MHTML_DATA: 2,
    MHTML_END: 3,
  };

  let asset: IMHtmlMedia | undefined;
  const headers: Record<string, string> = {};
  let content: Record<string, string> = {};
  const media: Record<string, IMHtmlMedia> = {};
  const frames: Record<string, IMHtmlMedia> = {};
  let location: string | undefined;
  let encoding: string | undefined;
  let type: string | undefined;
  let id: string | undefined;
  let state: number;
  let key: string | undefined;
  let next: string;
  let index: string | undefined;
  let i: number;
  let l: number;
  let boundary: string | undefined;

  // Initial state and index.
  state = MHTML_FSM.MHTML_HEADERS;
  i = l = 0;

  // Discards characters until a non-whitespace character is encountered.
  function trim() {
    while (/\s/.test(mhtml[i] ?? '')) {
      assert(i < mhtml.length - 1, 'Unexpected EOF');
      if (mhtml[++i] == '\n') {
        l++;
      }
    }
  }

  // Returns the next line from the index.
  function getLine(encoding?: string): string {
    const j = i;

    // Wait until a newline character is encountered or when we exceed the str length.
    while (mhtml[i] !== '\n') {
      assert(i < mhtml.length - 1, 'Unexpected EOF');
      i++;
    }
    i++;
    l++;

    const line = mhtml.substring(j, i);

    // Return the (decoded) line.
    if (encoding === 'quoted-printable') {
      return QuotedPrintable.decode(line);
    }
    if (encoding === 'base64') {
      return line.trim();
    }
    return line;
  }

  // Splits headers from the first instance of ':'.
  function splitHeaders(line: string, obj: Record<string, string>) {
    const m = line.indexOf(':');
    if (m > -1) {
      key = line.substring(0, m).trim();
      obj[key] = line.substring(m + 1, line.length).trim();
    } else {
      assert(typeof key !== 'undefined', `Missing MHTML headers; Line ${l}`);
      obj[key] += line.trim();
    }
  }

  while (state != MHTML_FSM.MHTML_END) {
    switch (state) {
      // Fetch document headers including the boundary to use.
      case MHTML_FSM.MHTML_HEADERS: {
        next = getLine();
        // Use a new line or null character to determine when we should
        // stop processing headers.
        if (next.trim() !== '') {
          splitHeaders(next, headers);
        } else {
          assert(
            typeof headers['Content-Type'] !== 'undefined',
            `Missing document content type; Line ${l}`
          );
          const matches = headers['Content-Type'].match(/boundary=(.*)/m);

          // Ensure the extracted boundary exists.
          assert(
            matches != null,
            `Missing boundary from document headers; Line ${l}`
          );
          const matchedBoundary = matches[1];
          assert(matchedBoundary !== undefined, `Missing boundary; Line ${l}`);
          boundary = matchedBoundary.replace(/\"/g, '');

          trim();
          next = getLine();

          // Expect the next boundary to appear.
          assert(next.includes(boundary), `Expected boundary; Line ${l}`);
          content = {};
          state = MHTML_FSM.MTHML_CONTENT;
        }
        break;
      }

      // Parse and store content headers.
      case MHTML_FSM.MTHML_CONTENT: {
        next = getLine();

        // Use a new line or null character to determine when we should
        // stop processing headers.
        if (next.trim() !== '') {
          splitHeaders(next, content);
        } else {
          encoding = content['Content-Transfer-Encoding']?.toLowerCase();
          const contentType = content['Content-Type'];
          type = contentType?.split(';', 1)[0]?.trim().toLowerCase();
          const charset = contentType?.match(/;\s*charset\s*=\s*["']?([^;"'\s]+)/i)?.[1];
          id = content['Content-ID'];
          location = content['Content-Location'];

          // Assume the first boundary to be the document.
          if (typeof index === 'undefined') {
            index = location;
            const isHtml =
              type === 'text/html' || type === 'application/xhtml+xml';
            assert(
              typeof index !== 'undefined' && isHtml,
              `Index not found; Line ${l}`
            );
          }

          // Ensure the extracted information exists.
          assert(
            typeof id !== 'undefined' || typeof location !== 'undefined',
            `ID or location header not provided;  Line ${l}`
          );
          assert(
            typeof encoding !== 'undefined',
            `Content-Transfer-Encoding not provided;  Line ${l}`
          );
          assert(
            typeof type !== 'undefined',
            `Content-Type not provided; Line ${l}`
          );

          asset = {
            encoding: encoding,
            type: type,
            ...(charset && { charset }),
            data: '',
            id: id,
          };

          // Keep track of frames by ID.
          if (typeof id !== 'undefined') {
            frames[id] = asset;
          }

          // Keep track of resources by location.
          if (
            typeof location !== 'undefined' &&
            typeof media[location] === 'undefined'
          ) {
            media[location] = asset;
          }

          trim();
          content = {};
          state = MHTML_FSM.MHTML_DATA;
        }
        break;
      }

      // Map data to content.
      case MHTML_FSM.MHTML_DATA: {
        assert(asset !== undefined, `Missing content asset; Line ${l}`);
        assert(boundary !== undefined, `Missing boundary; Line ${l}`);
        next = getLine(encoding);

        // Build the decoded string.
        while (!next.includes(boundary)) {
          asset.data += next;
          next = getLine(encoding);
        }

        try {
          // Decode unicode.
          asset.data = decodeURIComponent(escape(asset.data));
          if (asset.encoding === 'quoted-printable') {
            delete asset.encoding;
          }
        } catch (e) {
          switch (asset.type) {
            case 'text/html': {
              const charset = asset.data.match(
                /<meta(?!\s*(?:name|value)\s*=)(?:[^>]*?content\s*=[\s"']*)?([^>]*?)[\s"';]*charset\s*=[\s"']*([^\s"'/>]*)/
              );
              if (asset.encoding === 'quoted-printable') {
                if (Array.isArray(charset) && charset[2]) {
                  try {
                    asset.data = new TextDecoder(charset[2]).decode(
                      asciiToUint8Array(asset.data)
                    );
                  } catch (error) {
                    if (charset[2] === 'GBK') {
                      asset.data = decode(asciiToUint8Array(asset.data));
                    }
                  }
                }
              }
              break;
            }
            default: {
              // TODO: 加监控
            }
          }
        }

        // Set the finishing state if there are no more characters.
        state =
          i >= mhtml.length - 1 ? MHTML_FSM.MHTML_END : MHTML_FSM.MTHML_CONTENT;
        break;
      }
    }
  }

  assert(index !== undefined, 'Index not found');

  return {
    frames: frames,
    media: media,
    index: index,
    headers,
  };
};

export { parseMhtml };
