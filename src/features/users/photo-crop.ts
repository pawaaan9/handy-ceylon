export type Size = { width: number; height: number };

/**
 * Which square of a photo is kept: its middle, in the photo's own pixels, and
 * how far it's magnified. At zoom 1 it's the largest square the photo holds.
 */
export type Crop = { x: number; y: number; zoom: number };

/** The saved photo's width and height. It's shown at 80 pixels or less, so this stays sharp on any screen. */
export const PHOTO_SIZE = 800;
/** Zooming in further than this many pixels across would look blurred. */
const SMALLEST_SIDE = 200;
const MOST_ZOOM = 5;

const between = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const shortSide = (size: Size) => Math.min(size.width, size.height);

export const maxZoom = (size: Size) => between(shortSide(size) / SMALLEST_SIDE, 1, MOST_ZOOM);

/** How many of the photo's pixels the square is across. */
export const cropSide = (size: Size, crop: Crop) => shortSide(size) / crop.zoom;

/** The nearest crop that has no empty edge. */
export function keepInside(size: Size, crop: Crop): Crop {
  const zoom = between(crop.zoom, 1, maxZoom(size));
  const half = shortSide(size) / zoom / 2;
  return { zoom, x: between(crop.x, half, size.width - half), y: between(crop.y, half, size.height - half) };
}

export const centredCrop = (size: Size): Crop => ({ x: size.width / 2, y: size.height / 2, zoom: 1 });

/** Drags the photo under the square. Distances are parts of the square's width: 0.5 is half of it. */
export function dragCrop(size: Size, crop: Crop, right: number, down: number): Crop {
  const side = cropSide(size, crop);
  return keepInside(size, { ...crop, x: crop.x - right * side, y: crop.y - down * side });
}

/** Zooms while the spot at `right`, `down` from the middle (in parts of the square's width) stays where it is. */
export function zoomCrop(size: Size, crop: Crop, zoom: number, right = 0, down = 0): Crop {
  const next = between(zoom, 1, maxZoom(size));
  const shift = cropSide(size, crop) - cropSide(size, { ...crop, zoom: next });
  return keepInside(size, { zoom: next, x: crop.x + right * shift, y: crop.y + down * shift });
}

/** The same square after the photo is turned a quarter to the right. `size` is from before the turn. */
export const turnCrop = (size: Size, crop: Crop): Crop => ({ ...crop, x: size.height - crop.y, y: crop.x });
