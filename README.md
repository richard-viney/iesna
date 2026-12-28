<div align="center">
  <img src="https://emoji2svg.deno.dev/api/💡" height="160px">
  <h1>IESNA</h1>
  <p>
    <strong>
      TypeScript library for parsing and rendering the
      <br/>
      IESNA LM-63 Photometric file format
    </strong>
    <br />
  </p>

[<img src="https://img.shields.io/github/v/release/richard-viney/iesna">](https://github.com/richard-viney/iesna/releases/latest)
[<img src="https://img.shields.io/badge/semantic--release-angular-e10079?logo=semantic-release">](https://github.com/semantic-release/semantic-release)
[<img src="https://github.com/richard-viney/iesna/actions/workflows/test.yml/badge.svg">](https://github.com/richard-viney/iesna/actions/workflows/test.yml)
[<img src="https://img.shields.io/badge/License-MIT-blue.svg">](https://opensource.org/license/mit)
</div>

## About

This project is heavily based on the original publication "Parsing The IESNA
LM-63 Photometric Data File" and its accompanying source code, which can be
found [here](./vendor/iesna-c).

## Demo

There is a demo of rendering IES documents in the browser available
[here](https://richard-viney.github.io/iesna).

To run it locally: `npm install && npm run dev`.

## Usage

To render an IES document to an HTML canvas using this library:

```ts
import * as IESNA from "iesna";

const iesData = IESNA.parse("IES document goes here");

IESNA.renderToCanvas({
  iesData,
  canvas: document.getElementsByTagName("canvas")[0],
});
```

This renders the light shining onto a wall, with a brightness of 1 being the
light's peak candela shining directly onto the closest point on the wall. The
following options are available:

| Option               | Default  | Description                                                                                                            |
| -------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------- |
| `view`               | `"wall"` | `"wall"`, `"floor"` to look straight down from the light, or `"slice"` to see the shape of its beam                    |
| `distance`           | 1        | Distance from the light to the wall or floor, or that a slice's brightness is relative to                              |
| `viewWidth`          | 4        | Width of the visible area                                                                                              |
| `horizontalAngle`    | 270      | Horizontal angle that the wall is at, or that is at the top of a floor, in degrees. A slice is at right angles to this |
| `convertSampleToRGB` | Gray     | Returns the linear color to use for an illuminance sample                                                              |

A slice is a vertical plane through the light, seen from the side. It shows how bright a
surface facing the light would be at each point. A brightness of 1 is the light's peak
candela at `distance`, and points closer to the light can be brighter than this.

### Sampling

Use a sampler to get the light's output in any direction:

```ts
const sampler = IESNA.createSampler(iesData);

// Luminous intensity in candela, by angle or by direction
sampler.candela({ vertical: 45, horizontal: 90 });
sampler.candelaTowards({ x: 0, y: -1, z: 1 });

// Illuminance at a position, i.e. candela divided by the distance squared
sampler.illuminance({ x: 0, y: -2, z: 1 });

// Full beam angle in degrees, where candela is at least half of its maximum
sampler.beamAngle();
sampler.beamAngle({ horizontal: 90 });

// Field angle, which uses 10% of the maximum
sampler.beamAngle({ threshold: 0.1 });
```

Beam angles are measured across the vertical plane at the given horizontal angle,
which defaults to 0. They differ between planes if the light isn't round. If a light
has several beams, e.g. it shines both up and down, then the result covers all of them
together.

The light is at the origin, and its axes are:

| Direction | Vertical angle | Horizontal angle |
| --------- | -------------- | ---------------- |
| `-y`      | 0° (down)      | Any              |
| `+y`      | 180° (up)      | Any              |
| `+x`      | 90°            | 0°               |
| `-z`      | 90°            | 90°              |
| `-x`      | 90°            | 180°             |
| `+z`      | 90°            | 270°             |

These axes are right-handed, the same as three.js, and horizontal angles increase
counterclockwise when seen from above. For left-handed axes with `+y` up, such as
Unity's, negate `z` so that the light isn't mirrored.

### Reading documents

`IESNA.parse()` returns all of the information in the document. Header names are
always uppercase. Headers are lists because they can appear more than once, and are
undefined if they aren't in the document:

```ts
const manufacturer = iesData.headers.MANUFAC?.[0].value;
```

### Errors

- `IESNA.parse()` throws an `IesParseError` if the document isn't valid. Its `line`
  property is the line number of the error.
- `IESNA.createSampler()` and `IESNA.renderToCanvas()` throw an
  `IesUnsupportedError` if the document is valid but can't be sampled.

## Limitations

- Only Type C photometric data can be sampled and rendered. Type A and Type B
  documents can be parsed.
- Tilt multipliers aren't applied, but are available in `iesData.tilt`. Separate
  tilt files aren't loaded.

## Upgrading from v2

- Replace `sample({ iesData, x, y, z })` with
  `createSampler(iesData).illuminance({ x: -x, y: -y, z })`. The signs are because
  `+y` is now up instead of down, and 0° horizontal is now `+x` instead of `-x`.
  Create the sampler once and reuse it.
- `parse()` returns the horizontal angles and candela values that are in the
  document, and no longer expands them to 360 degrees. Use a sampler to get values
  at any angle.
- These fields in `IesData` have changed:

  | v2                               | v3                                                    |
  | -------------------------------- | ----------------------------------------------------- |
  | `photometricData.goniometerType` | `photometricData.photometricType`, e.g. `"C"`         |
  | `units`                          | `"feet"` or `"meters"`                                |
  | `dim`                            | `luminousOpening`                                     |
  | `tilt`                           | An object, e.g. `{ type: "none" }`                    |
  | `version`                        | Can be undefined                                      |
  | `headers`                        | Uppercase names, and undefined if not in the document |

- `renderToCanvas()` no longer has a `zoom` option. Use `viewWidth`, which is in
  the same units as `distance`. To render the same area as v2, use
  `viewWidth: canvas.width / zoom`. If `distance` was close to zero in order to see
  the shape of the beam, use `view: "slice"` instead.
- `convertSampleToRGB` is now passed illuminance relative to the light's peak,
  which is in the range 0-1. The second argument is the actual illuminance. For a
  wall, both now account for the angle that light hits it at, which v2 didn't, so the
  edges are darker.
- `convertSampleToRGB` now returns linear colors, which are converted to sRGB for
  you. Remove any gamma or sRGB conversion from it.
- Malformed documents that were previously accepted are now rejected, e.g. if
  angles aren't in ascending order.
- Only the main entry point can be imported, and not individual files.
