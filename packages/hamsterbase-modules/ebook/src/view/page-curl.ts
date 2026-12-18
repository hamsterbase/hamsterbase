// Page coordinates run from the binding to the turning edge.
export function curlGeometry(
  sheet: HTMLElement,
  sign: number,
  vertical: boolean,
  spread: boolean
) {
  const { width, height } = sheet.getBoundingClientRect();
  const w = vertical ? height : width;
  const h = vertical ? width : height;
  const span = spread ? w / 2 : w;
  const x = (u: number) => (sign > 0 ? u : w - u);
  const px = (n: number) => Math.round(n * 100) / 100 + 'px';
  const point = (u: number, v: number) =>
    vertical ? px(v) + ' ' + px(x(u)) : px(x(u)) + ' ' + px(v);
  const matrix = (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number
  ) =>
    'matrix(' +
    (vertical ? [d, c, b, a, f, e] : [a, b, c, d, e, f]).join(',') +
    ')';

  return (t: number, tilt = 0) => {
    const lift = Math.sin(t * Math.PI);
    const center = w - span * t;
    const slope = -Math.min((span * 0.32) / h, 0.28) * tilt * lift;
    const top = center - (slope * h) / 2,
      bottom = center + (slope * h) / 2;
    const k = 2 / (1 + slope * slope);
    function edge(u: number, v: number) {
      const distance = (w - u) * k;
      return point(w - distance, v + slope * distance);
    }
    // A straight fold has just four vertices, including when tilted.
    const crease = point(top, 0) + ',' + point(bottom, h);
    const origin = x(spread ? w : 0);
    const direction = spread ? -1 : 1;
    const offset = (origin - top) * k;
    const width = span * lift * 0.4;
    return {
      front: {
        clipPath:
          'polygon(' + point(0, 0) + ',' + crease + ',' + point(0, h) + ')',
      },
      reveal: {
        clipPath:
          'polygon(' + point(w, 0) + ',' + crease + ',' + point(w, h) + ')',
      },
      fold: {
        clipPath:
          'polygon(' +
          crease +
          ',' +
          edge(bottom, h) +
          ',' +
          edge(top, 0) +
          ')',
      },
      ink: {
        transform: matrix(
          (1 - k) * direction,
          slope * k * direction * sign,
          slope * k * sign,
          k - 1,
          x(origin - offset),
          slope * offset
        ),
      },
      light: {
        transform: matrix(
          (sign * width) / w,
          0,
          sign * slope,
          1,
          x(top - width / 2),
          0
        ),
        opacity: lift,
      },
    };
  };
}

export function curlFrames(
  sheet: HTMLElement,
  sign: number,
  vertical: boolean,
  spread: boolean
) {
  const pose = curlGeometry(sheet, sign, vertical, spread);
  return Array.from({ length: 17 }, (_, i) =>
    pose((1 - Math.cos((Math.PI * i) / 16)) / 2)
  );
}
