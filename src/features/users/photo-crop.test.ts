import { describe, expect, it } from "vitest";

import { centredCrop, cropSide, dragCrop, keepInside, maxZoom, turnCrop, zoomCrop } from "./photo-crop";

const wide = { width: 3000, height: 2000 };
const tall = { width: 1200, height: 1600 };

describe("cropping a profile photo", () => {
  it("starts with the largest square, from the middle", () => {
    expect(centredCrop(wide)).toEqual({ x: 1500, y: 1000, zoom: 1 });
    expect(cropSide(wide, centredCrop(wide))).toBe(2000);
    expect(cropSide(tall, centredCrop(tall))).toBe(1200);
  });

  it("follows the finger and stops at the photo's edges", () => {
    const start = centredCrop(wide);
    // Dragging right by a tenth of the square brings in what was on the left.
    expect(dragCrop(wide, start, 0.1, 0)).toEqual({ x: 1300, y: 1000, zoom: 1 });
    expect(dragCrop(wide, start, 9, 9)).toEqual({ x: 1000, y: 1000, zoom: 1 });
    expect(dragCrop(wide, start, -9, -9)).toEqual({ x: 2000, y: 1000, zoom: 1 });
    expect(dragCrop(tall, centredCrop(tall), 0, 9)).toEqual({ x: 600, y: 600, zoom: 1 });
  });

  it("keeps what's under the pointer in place while zooming", () => {
    const start = centredCrop(wide);
    const spot = (crop: typeof start, right: number, down: number) => [crop.x + right * cropSide(wide, crop), crop.y + down * cropSide(wide, crop)];
    const zoomed = zoomCrop(wide, start, 2, 0.25, -0.25);
    expect(cropSide(wide, zoomed)).toBe(1000);
    expect(spot(zoomed, 0.25, -0.25)).toEqual(spot(start, 0.25, -0.25));
    // Zooming out again from a corner can't leave an empty edge.
    const corner = dragCrop(wide, zoomed, -9, -9);
    expect(corner).toEqual({ x: 2500, y: 1500, zoom: 2 });
    expect(zoomCrop(wide, corner, 0.2)).toEqual({ x: 2000, y: 1000, zoom: 1 });
  });

  it("doesn't zoom in until a photo is blurred", () => {
    expect(maxZoom(wide)).toBe(5);
    expect(maxZoom({ width: 500, height: 400 })).toBe(2);
    expect(maxZoom({ width: 90, height: 120 })).toBe(1);
    expect(keepInside({ width: 90, height: 120 }, { x: 0, y: 0, zoom: 4 })).toEqual({ x: 45, y: 45, zoom: 1 });
  });

  it("keeps the same square when the photo is turned", () => {
    const crop = keepInside(wide, { x: 700, y: 600, zoom: 2 });
    let [size, turned] = [wide, crop];
    for (let i = 0; i < 4; i++) {
      turned = turnCrop(size, turned);
      size = { width: size.height, height: size.width };
      expect(keepInside(size, turned)).toEqual(turned);
      if (i === 0) expect(turned).toEqual({ x: 1400, y: 700, zoom: 2 });
    }
    expect(turned).toEqual(crop);
  });
});
