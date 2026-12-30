/** How much lighter `lightenGrayscale` draws pixels, as a share of the way to white */
const GRAYSCALE_LIGHTENING = 0.35;

/** A shade of gray, for the pixels brighter than its threshold (and not brighter than the level above's) */
interface ShadeLevel {
  threshold: number;
  shade: number;
}

/**
 * Shades of gray of `shadeMidtones…`, from the brightest pixels down. The
 * darkest pixels turn light again, so only the midtones take ink. The
 * thresholds are meant for art with every brightness, from 0 to 255, equally
 * present.
 */
const MIDTONE_SHADES: ShadeLevel[] = [
  { threshold: 128, shade: 255 },
  { threshold: 95, shade: 230 },
  { threshold: 60, shade: 180 },
  { threshold: 20, shade: 210 },
  { threshold: -Infinity, shade: 245 },
];

/**
 * Shades of gray of `posterizeLight…`, from the brightest pixels down: a few
 * light grays, in the same order as the brightness. The thresholds are meant for art with every brightness, from 0 to 255,
 * equally present.
 */
const LIGHT_POSTER_SHADES: ShadeLevel[] = [
  { threshold: 170, shade: 255 },
  { threshold: 128, shade: 245 },
  { threshold: 95, shade: 235 },
  { threshold: 60, shade: 220 },
  { threshold: 20, shade: 170 },
  { threshold: -Infinity, shade: 150 },
];

/**
 * Share of the darkest, and of the brightest, pixels left out when measuring
 * the brightness range of art, so a few outliers don't set it.
 */
const BRIGHTNESS_RANGE_OUTLIERS = 0.01;

/**
 * Lines of `traceContoursAdaptive`, from the strongest edges down: pixels
 * among the art's strongest edges, up to a level's share of its pixels, take
 * its shade. Pixels of `connectedOnly` levels are only kept where they connect
 * to the lines of the other levels, so weak edges extend the contours (e.g.
 * where an outline fades) without adding traces of their own. The rest of the
 * art turns white.
 */
const CONTOUR_LINES: { share: number; shade: number; connectedOnly?: boolean }[] = [
  { share: 0.08, shade: 100 },
  { share: 0.2, shade: 160 },
  { share: 0.35, shade: 160, connectedOnly: true },
];

/**
 * Edge strength below which pixels are never contours, so flat art doesn't
 * turn its noise into lines to fill the shares of the levels.
 */
const MIN_CONTOUR_STRENGTH = 6;

/**
 * Pixels in the shortest contours kept: contours with fewer of them, like
 * dots and short traces not connected to anything, are noise.
 */
const MIN_CONTOUR_PIXELS = 10;

/**
 * Shade the midtones of the art in an area of the canvas in a few light grays
 * (`MIDTONE_SHADES`), with fixed thresholds: the darkest and the brightest
 * pixels both turn light, so only the midtones take ink. The thresholds are
 * the same for any art.
 *
 * Not used: kept to compare it with `shadeMidtonesAdaptive`.
 */
export const shadeMidtonesFixed = (ctx: CanvasRenderingContext2D, sx: number, sy: number, sw: number, sh: number) => {
  shadeByBrightness(ctx, sx, sy, sw, sh, () => MIDTONE_SHADES);
};

/**
 * Shade the midtones of the art in an area of the canvas in a few light grays
 * (`MIDTONE_SHADES`), with adaptive thresholds: the darkest and the brightest
 * pixels both turn light, so only the midtones take ink. The thresholds are
 * fitted to the art's brightness range, like `posterizeLightAdaptive` does.
 */
export const shadeMidtonesAdaptive = (
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
) => {
  shadeByBrightness(ctx, sx, sy, sw, sh, (brightnesses) => fitLevelsToBrightness(MIDTONE_SHADES, brightnesses));
};

/**
 * Posterize the art in an area of the canvas into a few light grays
 * (`LIGHT_POSTER_SHADES`), in the same order as its brightness, with fixed
 * thresholds: the same for any art.
 *
 * Not used: art that's mostly dark, bright or low in contrast falls into one
 * or two of the levels, so it comes out as flat gray or nearly blank (e.g.
 * Ishgard, the Holy See or Glasses of Urza). Kept to compare it with
 * `posterizeLightAdaptive`, which replaced it.
 */
export const posterizeLightFixed = (ctx: CanvasRenderingContext2D, sx: number, sy: number, sw: number, sh: number) => {
  shadeByBrightness(ctx, sx, sy, sw, sh, () => LIGHT_POSTER_SHADES);
};

/**
 * Posterize the art in an area of the canvas into a few light grays
 * (`LIGHT_POSTER_SHADES`), in the same order as its brightness, with adaptive
 * thresholds: fitted to the art's brightness range.
 *
 * The range is measured without the darkest and brightest outliers
 * (`BRIGHTNESS_RANGE_OUTLIERS`), and the thresholds move proportionally from
 * 0-255 into it: art that only goes from 100 to 200 is shaded like art going
 * from 0 to 255, while art with every brightness keeps the thresholds as they
 * are. So dark, bright or low-contrast art still gets every shade, though art
 * with a wide range but few dark pixels can come out darker than with
 * `posterizeLightFixed`.
 */
export const posterizeLightAdaptive = (
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
) => {
  shadeByBrightness(ctx, sx, sy, sw, sh, (brightnesses) => fitLevelsToBrightness(LIGHT_POSTER_SHADES, brightnesses));
};

/**
 * Levels with their thresholds moved from the range of uniform art to the
 * brightness range of some art, both measured leaving the outliers out. Art
 * with no range to speak of keeps the levels as they are.
 */
const fitLevelsToBrightness = (levels: ShadeLevel[], brightnesses: Float64Array) => {
  const [low, high] = getBrightnessRange(brightnesses);
  if (high - low < 1) return levels;

  const uniformLow = 255 * BRIGHTNESS_RANGE_OUTLIERS;
  const uniformHigh = 255 * (1 - BRIGHTNESS_RANGE_OUTLIERS);
  const scale = (high - low) / (uniformHigh - uniformLow);
  return levels.map(({ threshold, shade }) => ({ threshold: low + (threshold - uniformLow) * scale, shade }));
};

/**
 * Brightness range of some pixels, without the darkest and brightest
 * outliers: the brightness below which, and above which, that share of them
 * falls.
 */
const getBrightnessRange = (brightnesses: Float64Array): [number, number] => {
  const histogram = new Uint32Array(256);
  for (const brightness of brightnesses) histogram[Math.round(brightness)]++;

  const getPercentile = (share: number) => {
    const count = share * brightnesses.length;
    let seen = 0;
    for (let value = 0; value < 256; value++) {
      seen += histogram[value];
      if (seen > count) return value;
    }
    return 255;
  };
  return [getPercentile(BRIGHTNESS_RANGE_OUTLIERS), getPercentile(1 - BRIGHTNESS_RANGE_OUTLIERS)];
};

/**
 * Turn an area of the canvas into the shades of the levels its pixels' brightness falls in.
 *
 * @param getLevels - The levels to use, given the brightness of every pixel
 */
const shadeByBrightness = (
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  getLevels: (brightnesses: Float64Array) => ShadeLevel[],
) => {
  const imagePixels = ctx.getImageData(sx, sy, sw, sh);
  const data = imagePixels.data;

  const brightnesses = getBrightnesses(data);
  const levels = getLevels(brightnesses);
  for (const [i, brightness] of brightnesses.entries()) {
    const { shade } = levels.find(({ threshold }) => brightness > threshold) ?? levels[levels.length - 1];
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = shade;
  }
  ctx.putImageData(imagePixels, sx, sy);
};

/**
 * Turn the art in an area of the canvas to grayscale, lightened: each pixel's
 * brightness, moved part of the way to white (`GRAYSCALE_LIGHTENING`), so it
 * takes less ink.
 */
export const lightenGrayscale = (ctx: CanvasRenderingContext2D, sx: number, sy: number, sw: number, sh: number) => {
  const imagePixels = ctx.getImageData(sx, sy, sw, sh);
  const data = imagePixels.data;

  for (let i = 0; i < data.length; i += 4) {
    const brightness = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    data[i] = data[i + 1] = data[i + 2] = brightness + (255 - brightness) * GRAYSCALE_LIGHTENING;
  }
  ctx.putImageData(imagePixels, sx, sy);
};

/** Number of buckets for linear-time edge strength percentile selection */
const STRENGTH_HISTOGRAM_BUCKETS = 1024;

/** Tangent of 22.5° and 67.5°, used to quantize edge gradient angles without `Math.atan2` */
const TAN_22_5 = Math.SQRT2 - 1;
const TAN_67_5 = Math.SQRT2 + 1;

/**
 * Trace the contours of the art in an area of the canvas as thin gray lines
 * on white, with adaptive thresholds. Nothing else of the art stays.
 *
 * Contours are where the brightness changes fastest, measured with a Sobel
 * filter on the brightness, blurred first so texture and noise don't count.
 * Edges are thinned to the pixels where they're strongest across them, so
 * each contour is a single line, one pixel wide. The thresholds are shares of
 * the art's own edges (`CONTOUR_LINES`): its strongest edges take the darkest
 * lines, so low-contrast art gets as many
 * contours as high-contrast art. Edges weaker than `MIN_CONTOUR_STRENGTH` are
 * never contours, and contours shorter than `MIN_CONTOUR_PIXELS` (dots and
 * short traces not connected to anything) are left out as noise. Then the
 * lines left are extended with the weak edges connected to them (the
 * `connectedOnly` levels).
 */
export const traceContoursAdaptive = (
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
) => {
  const imagePixels = ctx.getImageData(sx, sy, sw, sh);
  const { data, width, height } = imagePixels;
  const pixelCount = width * height;

  const { strengths, thinStrengths, maxStrength } = getEdgeStrengths(
    blur(getBrightnesses(data), width, height),
    width,
    height,
  );
  // The thresholds come from the edges before thinning them, which leaves most pixels with no strength
  const thresholds = getContourThresholds(strengths, maxStrength);

  const shades = new Uint8Array(pixelCount);
  const extensionShades = new Uint8Array(pixelCount);
  shades.fill(255);
  extensionShades.fill(255);

  const levelCount = CONTOUR_LINES.length;
  let lowestThreshold = Infinity;
  for (let l = 0; l < levelCount; l++) {
    if (thresholds[l] < lowestThreshold) lowestThreshold = thresholds[l];
  }

  for (let i = 0; i < pixelCount; i++) {
    const strength = thinStrengths[i];
    if (strength <= lowestThreshold) continue;
    for (let l = 0; l < levelCount; l++) {
      if (strength > thresholds[l]) {
        if (CONTOUR_LINES[l].connectedOnly) {
          extensionShades[i] = CONTOUR_LINES[l].shade;
        } else {
          shades[i] = CONTOUR_LINES[l].shade;
        }
        break;
      }
    }
  }

  // Noise is removed before extending the lines, so weak edges don't make it long enough to stay
  const queue = new Int32Array(pixelCount);
  removeShortContours(shades, width, height, queue);
  extendContours(shades, extensionShades, width, height, queue);

  for (let i = 0, p = 0; i < pixelCount; i++, p += 4) {
    const shade = shades[i];
    data[p] = data[p + 1] = data[p + 2] = shade;
  }
  ctx.putImageData(imagePixels, sx, sy);
};

/**
 * Exact edge-strength threshold for each entry in `CONTOUR_LINES`, computed
 * in linear time via a coarse histogram followed by exact selection inside
 * only the buckets that contain the requested percentiles.
 */
const getContourThresholds = (strengths: Float64Array, maxStrength: number): Float64Array => {
  const levelCount = CONTOUR_LINES.length;
  const thresholds = new Float64Array(levelCount);
  const n = strengths.length;
  if (n === 0 || maxStrength <= MIN_CONTOUR_STRENGTH) {
    thresholds.fill(MIN_CONTOUR_STRENGTH);
    return thresholds;
  }

  const counts = new Uint32Array(STRENGTH_HISTOGRAM_BUCKETS);
  const valueBuckets = STRENGTH_HISTOGRAM_BUCKETS - 1;
  const range = maxStrength - MIN_CONTOUR_STRENGTH;
  const scale = valueBuckets / range;

  for (let i = 0; i < n; i++) {
    const s = strengths[i];
    if (s <= MIN_CONTOUR_STRENGTH) {
      counts[0]++;
    } else {
      let bucket = 1 + Math.floor((s - MIN_CONTOUR_STRENGTH) * scale);
      if (bucket >= STRENGTH_HISTOGRAM_BUCKETS) bucket = STRENGTH_HISTOGRAM_BUCKETS - 1;
      counts[bucket]++;
    }
  }

  const targetSlots = new Int8Array(levelCount);
  const targetOffsets = new Int32Array(levelCount);
  const bucketToSlot = new Int8Array(STRENGTH_HISTOGRAM_BUCKETS);
  bucketToSlot.fill(-1);
  const slotValues: Float64Array[] = [];
  const slotLengths = new Int32Array(levelCount);

  for (let l = 0; l < levelCount; l++) {
    const targetIndex = Math.floor((1 - CONTOUR_LINES[l].share) * (n - 1));
    if (targetIndex < counts[0]) {
      thresholds[l] = MIN_CONTOUR_STRENGTH;
      targetSlots[l] = -1;
      continue;
    }

    let seen = counts[0];
    let bucket = 1;
    while (bucket < STRENGTH_HISTOGRAM_BUCKETS - 1 && seen + counts[bucket] <= targetIndex) {
      seen += counts[bucket];
      bucket++;
    }
    let slot = bucketToSlot[bucket];
    if (slot === -1) {
      slot = slotValues.length;
      bucketToSlot[bucket] = slot;
      slotValues.push(new Float64Array(counts[bucket]));
    }
    targetSlots[l] = slot;
    targetOffsets[l] = targetIndex - seen;
  }

  if (slotValues.length > 0) {
    for (let i = 0; i < n; i++) {
      const s = strengths[i];
      if (s <= MIN_CONTOUR_STRENGTH) continue;
      let bucket = 1 + Math.floor((s - MIN_CONTOUR_STRENGTH) * scale);
      if (bucket >= STRENGTH_HISTOGRAM_BUCKETS) bucket = STRENGTH_HISTOGRAM_BUCKETS - 1;
      const slot = bucketToSlot[bucket];
      if (slot !== -1) {
        slotValues[slot][slotLengths[slot]++] = s;
      }
    }

    for (let s = 0; s < slotValues.length; s++) {
      slotValues[s].sort();
    }

    for (let l = 0; l < levelCount; l++) {
      const slot = targetSlots[l];
      if (slot !== -1) {
        thresholds[l] = Math.max(slotValues[slot][targetOffsets[l]], MIN_CONTOUR_STRENGTH);
      }
    }
  }

  return thresholds;
};

/**
 * Extend the contours of a grid of shades (the pixels that aren't white) with
 * the pixels of another grid of shades connected to them, directly or through
 * each other, by their sides or corners.
 */
const extendContours = (
  shades: Uint8Array,
  extensionShades: Uint8Array,
  width: number,
  height: number,
  queue: Int32Array,
) => {
  let tail = 0;
  for (let i = 0; i < shades.length; i++) {
    if (shades[i] !== 255) queue[tail++] = i;
  }

  const maxX = width - 1;
  const maxY = height - 1;
  for (let head = 0; head < tail; head++) {
    const pos = queue[head];
    const x = pos % width;
    const y = (pos - x) / width;
    const yStart = y > 0 ? y - 1 : 0;
    const yEnd = y < maxY ? y + 1 : maxY;
    const xStart = x > 0 ? x - 1 : 0;
    const xEnd = x < maxX ? x + 1 : maxX;

    for (let ny = yStart; ny <= yEnd; ny++) {
      const rowOffset = ny * width;
      for (let nx = xStart; nx <= xEnd; nx++) {
        const neighbor = rowOffset + nx;
        if (neighbor === pos || shades[neighbor] !== 255 || extensionShades[neighbor] === 255) continue;
        shades[neighbor] = extensionShades[neighbor];
        queue[tail++] = neighbor;
      }
    }
  }
};

/**
 * Turn white the contours, of a grid of shades, with fewer pixels than
 * `MIN_CONTOUR_PIXELS`: the pixels that aren't white, connected to each other
 * by their sides or corners.
 */
const removeShortContours = (shades: Uint8Array, width: number, height: number, queue: Int32Array) => {
  const seen = new Uint8Array(shades.length);
  const maxX = width - 1;
  const maxY = height - 1;

  for (let start = 0; start < shades.length; start++) {
    if (seen[start] || shades[start] === 255) continue;

    // Every pixel of the contour, found from its neighbors
    let tail = 0;
    queue[tail++] = start;
    seen[start] = 1;

    for (let head = 0; head < tail; head++) {
      const pos = queue[head];
      const x = pos % width;
      const y = (pos - x) / width;
      const yStart = y > 0 ? y - 1 : 0;
      const yEnd = y < maxY ? y + 1 : maxY;
      const xStart = x > 0 ? x - 1 : 0;
      const xEnd = x < maxX ? x + 1 : maxX;

      for (let ny = yStart; ny <= yEnd; ny++) {
        const rowOffset = ny * width;
        for (let nx = xStart; nx <= xEnd; nx++) {
          const neighbor = rowOffset + nx;
          if (seen[neighbor] || shades[neighbor] === 255) continue;
          seen[neighbor] = 1;
          queue[tail++] = neighbor;
        }
      }
    }

    if (tail < MIN_CONTOUR_PIXELS) {
      for (let i = 0; i < tail; i++) shades[queue[i]] = 255;
    }
  }
};

/**
 * Values of a grid blurred with the average of each value and its neighbors,
 * unrolled over interior pixels to avoid per-neighbor bounds clamping while
 * preserving the exact addition order.
 */
const blur = (values: Float64Array, width: number, height: number): Float64Array => {
  const blurred = new Float64Array(values.length);
  if (width === 0 || height === 0) return blurred;

  const lastX = width - 1;
  const lastY = height - 1;
  for (let y = 0; y < height; y++) {
    const prevRow = (y > 0 ? y - 1 : 0) * width;
    const currRow = y * width;
    const nextRow = (y < lastY ? y + 1 : lastY) * width;

    if (width === 1) {
      blurred[currRow] =
        (values[prevRow] +
          values[prevRow] +
          values[prevRow] +
          values[currRow] +
          values[currRow] +
          values[currRow] +
          values[nextRow] +
          values[nextRow] +
          values[nextRow]) /
        9;
      continue;
    }

    blurred[currRow] =
      (values[prevRow] +
        values[prevRow] +
        values[prevRow + 1] +
        values[currRow] +
        values[currRow] +
        values[currRow + 1] +
        values[nextRow] +
        values[nextRow] +
        values[nextRow + 1]) /
      9;

    for (let x = 1; x < lastX; x++) {
      blurred[currRow + x] =
        (values[prevRow + x - 1] +
          values[prevRow + x] +
          values[prevRow + x + 1] +
          values[currRow + x - 1] +
          values[currRow + x] +
          values[currRow + x + 1] +
          values[nextRow + x - 1] +
          values[nextRow + x] +
          values[nextRow + x + 1]) /
        9;
    }

    blurred[currRow + lastX] =
      (values[prevRow + lastX - 1] +
        values[prevRow + lastX] +
        values[prevRow + lastX] +
        values[currRow + lastX - 1] +
        values[currRow + lastX] +
        values[currRow + lastX] +
        values[nextRow + lastX - 1] +
        values[nextRow + lastX] +
        values[nextRow + lastX]) /
      9;
  }
  return blurred;
};

/**
 * Edge strength of each value of a grid: how fast the values change around it,
 * with a Sobel filter. Thinned, only where that's stronger than at its two
 * neighbors across the edge, and 0 elsewhere: along a blurred edge, the
 * strength peaks in its middle, which thinning keeps as a line one value wide.
 */
const getEdgeStrengths = (
  values: Float64Array,
  width: number,
  height: number,
): { strengths: Float64Array; thinStrengths: Float64Array; maxStrength: number } => {
  const length = values.length;
  const strengths = new Float64Array(length);
  const thinStrengths = new Float64Array(length);
  if (width === 0 || height === 0) return { strengths, thinStrengths, maxStrength: 0 };

  // Quantized direction across the edge: 0 = [1, 0], 1 = [1, 1], 2 = [0, 1], 3 = [1, -1]
  const directions = new Uint8Array(length);
  const lastX = width - 1;
  const lastY = height - 1;
  let maxStrength = 0;

  for (let y = 0; y < height; y++) {
    const prevRow = (y > 0 ? y - 1 : 0) * width;
    const currRow = y * width;
    const nextRow = (y < lastY ? y + 1 : lastY) * width;

    // Left border (x = 0)
    {
      const right = lastX > 0 ? 1 : 0;
      const tl = values[prevRow];
      const tc = tl;
      const tr = values[prevRow + right];
      const ml = values[currRow];
      const mr = values[currRow + right];
      const bl = values[nextRow];
      const bc = bl;
      const br = values[nextRow + right];
      const gx = tr + 2 * mr + br - tl - 2 * ml - bl;
      const gy = bl + 2 * bc + br - tl - 2 * tc - tr;
      const strength = Math.hypot(gx, gy);
      strengths[currRow] = strength;
      if (strength > maxStrength) maxStrength = strength;
      directions[currRow] = getDirectionAcrossEdge(gx, gy);
    }

    // Interior columns (1 <= x < lastX)
    for (let x = 1; x < lastX; x++) {
      const tl = values[prevRow + x - 1];
      const tc = values[prevRow + x];
      const tr = values[prevRow + x + 1];
      const ml = values[currRow + x - 1];
      const mr = values[currRow + x + 1];
      const bl = values[nextRow + x - 1];
      const bc = values[nextRow + x];
      const br = values[nextRow + x + 1];

      const gx = tr + 2 * mr + br - tl - 2 * ml - bl;
      const gy = bl + 2 * bc + br - tl - 2 * tc - tr;
      const strength = Math.hypot(gx, gy);
      const idx = currRow + x;
      strengths[idx] = strength;
      if (strength > maxStrength) maxStrength = strength;
      directions[idx] = getDirectionAcrossEdge(gx, gy);
    }

    // Right border (x = lastX, when width > 1)
    if (lastX > 0) {
      const tl = values[prevRow + lastX - 1];
      const tc = values[prevRow + lastX];
      const tr = tc;
      const ml = values[currRow + lastX - 1];
      const mr = values[currRow + lastX];
      const bl = values[nextRow + lastX - 1];
      const bc = values[nextRow + lastX];
      const br = bc;
      const gx = tr + 2 * mr + br - tl - 2 * ml - bl;
      const gy = bl + 2 * bc + br - tl - 2 * tc - tr;
      const strength = Math.hypot(gx, gy);
      const idx = currRow + lastX;
      strengths[idx] = strength;
      if (strength > maxStrength) maxStrength = strength;
      directions[idx] = getDirectionAcrossEdge(gx, gy);
    }
  }

  for (let y = 0; y < height; y++) {
    const currRow = y * width;
    const isBorderY = y === 0 || y === lastY;

    for (let x = 0; x < width; x++) {
      const idx = currRow + x;
      const strength = strengths[idx];
      if (strength === 0) continue;

      const dir = directions[idx];
      let before: number;
      let after: number;

      if (!isBorderY && x > 0 && x < lastX) {
        if (dir === 0) {
          before = strengths[idx - 1];
          after = strengths[idx + 1];
        } else if (dir === 1) {
          before = strengths[idx - width - 1];
          after = strengths[idx + width + 1];
        } else if (dir === 2) {
          before = strengths[idx - width];
          after = strengths[idx + width];
        } else {
          before = strengths[idx + width - 1];
          after = strengths[idx - width + 1];
        }
      } else {
        const dx = dir === 2 ? 0 : 1;
        const dy = dir === 0 ? 0 : dir === 3 ? -1 : 1;
        const bx = x - dx < 0 ? 0 : x - dx > lastX ? lastX : x - dx;
        const by = y - dy < 0 ? 0 : y - dy > lastY ? lastY : y - dy;
        const ax = x + dx < 0 ? 0 : x + dx > lastX ? lastX : x + dx;
        const ay = y + dy < 0 ? 0 : y + dy > lastY ? lastY : y + dy;
        before = strengths[by * width + bx];
        after = strengths[ay * width + ax];
      }

      // Of two equally strong values in the middle of an edge, only the first one is kept
      if (strength > before && strength >= after) thinStrengths[idx] = strength;
    }
  }

  return { strengths, thinStrengths, maxStrength };
};

/**
 * Quantized direction to the nearest neighbor across the edge:
 * 0 = right [1, 0], 1 = down-right [1, 1], 2 = down [0, 1], 3 = up-right [1, -1] (y grows downwards).
 */
const getDirectionAcrossEdge = (gx: number, gy: number): number => {
  if (gy === 0) return 0;
  if (gx === 0) return 2;
  const ax = gx < 0 ? -gx : gx;
  const ay = gy < 0 ? -gy : gy;
  if (gx > 0 === gy > 0) {
    if (ay < ax * TAN_22_5) return 0;
    if (ay < ax * TAN_67_5) return 1;
    return 2;
  }
  if (ay <= ax * TAN_22_5) return 0;
  if (ay > ax * TAN_67_5) return 2;
  return 3;
};

/**
 * Brightness of each pixel of some image data, from 0 to 255.
 */
const getBrightnesses = (data: Uint8ClampedArray): Float64Array => {
  const pixelCount = data.length / 4;
  const brightnesses = new Float64Array(pixelCount);
  for (let i = 0, p = 0; i < pixelCount; i++, p += 4) {
    brightnesses[i] = 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
  }
  return brightnesses;
};
