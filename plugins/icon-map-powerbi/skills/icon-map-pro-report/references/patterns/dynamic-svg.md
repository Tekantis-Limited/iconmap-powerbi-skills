<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Dynamic SVG - charts and badges drawn by DAX, on the map

A DAX measure can return SVG markup as text, and the map draws it as an image that changes with every slicer and
selection: a day strip inside a hover card, a donut that splits by status at each station, an on-time badge at the
end of a route. No other Power BI map does this. Three places take one:

| Where | Property | Bound with |
|---|---|---|
| 1. **Card label image** | `labels.labelImage` | `bindings: [{ "object": "labels", "property": "labelImage", "measure": "..." }]` |
| 2. **Image marker** at each point | the `imageWKT` role, `images` layer | role key `"wkt": { "measure": "..." }` |
| 3. **Image at a line end** | `linesConfiguration.imageAtOrigin` / `imageAtDestination`; `wktConfiguration.startImage` / `imageAtDestination` | `bindings` with a `measure` |

Worked report spec: `examples/patterns/dynamic-svg.spec.json` (page "Stations": card labels plus measure-drawn image
markers; page "Routes": images at both ends of origin-destination lines). The WKT line-end variant below is not in it.

## Rules that apply to all three

- **Return raw markup starting `<svg`.** The visual turns it into a `data:` URI itself (it also accepts an `<?xml`
  declaration, `data:image/...` and `https://`). Raw markup needs no escaping beyond XML. If you do build a
  `data:image/svg+xml;utf8,` URI yourself, `#` must be `%23` and `%` must be `%25`, or the image is cut off at the
  first color.
- **DAX strings use double quotes, so use single quotes for SVG attributes**: `"<rect x='4' fill='#E10A0A'/>"`. A
  literal double quote inside a DAX string is `""`.
- **Escape data text** that goes into `<text>`: `SUBSTITUTE ( SUBSTITUTE ( name, "&", "&amp;" ), "<", "&lt;" )`. One
  ampersand in a station name blanks the whole image.
- **Always set `xmlns='http://www.w3.org/2000/svg'`, `width`, `height` and `viewBox`.** Keep the viewBox aspect equal
  to the size the map draws it at, or it letterboxes.
- **Numbers into attributes through `FORMAT ( x, "0.0" )`.** A raw decimal in a non-English locale can come out with
  a comma (`12,5`), which SVG reads as two numbers.
- **Return `BLANK ()` where nothing should draw** (a row of another layer in a union table, an empty selection).
- **Every distinct string is a separate image** the map rasterises and caches. Hundreds per page is fine; one unique
  SVG per row on 20,000 rows is not.
- **Heavy or static SVGs belong in a column**, precomputed at build time, not a measure. A text column is capped at
  32,766 characters; keep measures compact too, since they run per row on every interaction.
- **Font**: `font-family='Segoe UI, Arial'`; it renders in the browser, not in Power BI.
- **Read related values once, outside `FILTER ( ALL ( ... ) )`.** A measure such as `[Selected slot]` evaluated inside
  the filter's row context transitions through the relationship and returns each row's own value, so every row matches
  (see `interactions.md`).

## 1. Card label images

Card labels (`labels.labelStyle` `glass`, `glassDark`, `card` or `neon`) draw a title, text, an image and a footer
per row, each bindable to a measure:

```jsonc
"bindings": [
  { "object": "labels", "property": "labelTitle",  "measure": "Station card title" },
  { "object": "labels", "property": "labelText",   "measure": "Station card text" },
  { "object": "labels", "property": "labelImage",  "measure": "Station day strip" },
  { "object": "labels", "property": "labelFooter", "measure": "Station card footer" }
],
"objects": { "labels": {
  "show": "yes", "labelStyle": "glassDark", "labelDisplay": "hover", "alwaysShowTitle": true,
  "pointer": "stem", "stemLength": 28, "position": "above",
  "fontSize": 18, "fontSize2": 18, "maxWidth": 430,
  "labelImageHeight": 104, "labelImageLayout": "above",
  "zIndex": 9999, "avoidCollisions": true } }
```

**Sizing - the part that goes wrong:**

- The card is typeset once at `max(fontSize, fontSize2)` and then scaled, **image included**, to the zoom-interpolated
  size: `fontSize` at `fontSizeZoom` (default 5) up to `fontSize2` at `fontSizeZoom2` (default 10). `fontSize2`
  defaults to 16, so setting only `fontSize: 11` draws every card at about 69%. **Set both**, equal for a fixed size.
  The validator warns when a card style sets `fontSize` without `fontSize2`.
- The image is drawn `labelImageHeight` high, then narrowed to the card's `maxWidth`. Design the SVG at the card's
  aspect: a 300-wide viewBox in a 430-470 px card with a 104-170 px image works.
- **Text in the SVG at 13 px or more** (in viewBox units at a 300-wide viewBox). 9.5 px was unreadable in Desktop at
  *Fit to page*.
- Cards far from the camera shrink with perspective, to about 0.6x on a tilted map.
- If the SVG's height varies with the data (a bar per cause), the card jumps in size between rows. Fix the viewBox
  height and leave unused rows empty.

**Presentation:** `labelDisplay: "hover"` keeps a busy map readable; `"always"` is for a handful of rows. A `stem`
pointer lifts the card clear of its own marker. `zIndex` above the markers (the label default is 950; images are 410)
stops badges drawing over cards.

**Day strip** - every movement of the day as a tick, departures above the line, arrivals below:

```
Station day strip =
VAR code = SELECTEDVALUE ( stations[code] )
RETURN IF ( ISBLANK ( code ), BLANK (),
    "<svg xmlns='http://www.w3.org/2000/svg' width='300' height='72' viewBox='0 0 300 72'>"
    & "<line x1='8' y1='30' x2='292' y2='30' stroke='#64748b' stroke-width='1'/>"
    & CONCATENATEX ( FILTER ( movements, movements[direction] = "Departure" ),
        "<rect x='" & FORMAT ( 8 + movements[minute_of_day] / 1440 * 284, "0.0" )
        & "' y='10' width='3' height='18' rx='1' fill='" & movements[status_color] & "'/>", "" )
    & CONCATENATEX ( FILTER ( movements, movements[direction] = "Arrival" ),
        "<rect x='" & FORMAT ( 8 + movements[minute_of_day] / 1440 * 284, "0.0" )
        & "' y='32' width='3' height='18' rx='1' fill='" & movements[status_color] & "'/>", "" )
    & "<text x='8' y='68' font-family='Segoe UI, Arial' font-size='13' fill='#94a3b8'>00:00</text>"
    & "<text x='150' y='68' text-anchor='middle' font-family='Segoe UI, Arial' font-size='13' fill='#94a3b8'>12:00</text>"
    & "<text x='292' y='68' text-anchor='end' font-family='Segoe UI, Arial' font-size='13' fill='#94a3b8'>24:00</text></svg>" )
```

(`movements` relates to `stations`, so in the card's row the ticks are that station's.)

**Progress bar:**

```
Boarding bar =
VAR p = SELECTEDVALUE ( flights[boarded_pct] )
VAR w = FORMAT ( 4 + MAX ( 0, MIN ( 100, p ) ) / 100 * 292, "0.0" )
RETURN IF ( ISBLANK ( p ), BLANK (),
    "<svg xmlns='http://www.w3.org/2000/svg' width='300' height='48' viewBox='0 0 300 48'>"
    & "<rect x='4' y='8' width='292' height='14' rx='7' fill='#1e293b'/>"
    & "<rect x='4' y='8' width='" & w & "' height='14' rx='7' fill='#E10A0A'/>"
    & "<text x='4' y='42' font-family='Segoe UI, Arial' font-size='13' fill='#94a3b8'>Boarded</text>"
    & "<text x='296' y='42' text-anchor='end' font-family='Segoe UI, Arial' font-size='13' font-weight='700' fill='#e8ecf2'>"
    & FORMAT ( p, "0" ) & "%</text></svg>" )
```

**Sparkline, this year against last year, ignoring the month slicer** - the card keeps the whole trend while the rest
of the page follows the month:

```
Route sparkline =
VAR rt = SELECTEDVALUE ( routes[route] )
VAR t = CALCULATETABLE (
    ADDCOLUMNS ( VALUES ( 'Date'[Month] ), "p", [On-time %] * 100, "q", [On-time % LY] * 100 ),
    REMOVEFILTERS ( 'Date'[Month] ) )
RETURN IF ( ISBLANK ( rt ), BLANK (),
    "<svg xmlns='http://www.w3.org/2000/svg' width='300' height='80' viewBox='0 0 300 80'>"
    & "<polyline fill='none' stroke='#64748b' stroke-width='1.6' points='"
    & CONCATENATEX ( FILTER ( t, NOT ISBLANK ( [q] ) ),
        FORMAT ( 12 + ( MONTH ( 'Date'[Month] ) - 1 ) * 25, "0.0" ) & "," & FORMAT ( 64 - [q] / 100 * 56, "0.0" ), " ", 'Date'[Month], ASC )
    & "'/><polyline fill='none' stroke='#e8ecf2' stroke-width='2' points='"
    & CONCATENATEX ( FILTER ( t, NOT ISBLANK ( [p] ) ),
        FORMAT ( 12 + ( MONTH ( 'Date'[Month] ) - 1 ) * 25, "0.0" ) & "," & FORMAT ( 64 - [p] / 100 * 56, "0.0" ), " ", 'Date'[Month], ASC )
    & "'/><text x='12' y='78' font-family='Segoe UI, Arial' font-size='13' fill='#94a3b8'>Jan</text>"
    & "<text x='288' y='78' text-anchor='end' font-family='Segoe UI, Arial' font-size='13' fill='#94a3b8'>Dec</text></svg>" )
```

Pair it with `{ "from": "s_month", "to": "<other visual>", "type": "none" }` only where a native chart should also
ignore the slicer; the measure's `REMOVEFILTERS` is what frees the card.

**Top causes as bars, fixed height** (five slots whether or not five causes exist):

```
Cause bars =
VAR t = TOPN ( 5, ADDCOLUMNS ( VALUES ( delays[cause] ), "m", [Delay minutes] ), [m], DESC )
VAR mx = MAXX ( t, [m] )
VAR r = ADDCOLUMNS ( t, "i",       -- 1..5, ties broken by name so no two bars share a row
    COUNTROWS ( FILTER ( t, [m] > EARLIER ( [m] ) || ( [m] = EARLIER ( [m] ) && delays[cause] < EARLIER ( delays[cause] ) ) ) ) + 1 )
RETURN IF ( ISBLANK ( mx ), BLANK (),
    "<svg xmlns='http://www.w3.org/2000/svg' width='300' height='140' viewBox='0 0 300 140'>"
    & CONCATENATEX ( r,
        "<text x='0' y='" & FORMAT ( [i] * 27 - 9, "0" ) & "' font-family='Segoe UI, Arial' font-size='13' fill='#e8ecf2'>"
        & SUBSTITUTE ( delays[cause], "&", "&amp;" ) & "</text>"
        & "<rect x='120' y='" & FORMAT ( [i] * 27 - 22, "0" ) & "' width='" & FORMAT ( [m] / mx * 170, "0.0" )
        & "' height='15' rx='3' fill='#E10A0A'/>", "", [i], ASC )
    & "</svg>" )
```

A gantt is the same shape with `x` and `width` from start and end times.

## 2. Image markers drawn by a measure

Bind the `imageWKT` role to a measure and switch on the `images` layer (not `wkt`, which would try to read the SVG as
geometry):

```jsonc
{ "kind": "iconMapPro", "table": "stations", "id": "code", "lat": "lat", "lon": "lon",
  "wkt": { "measure": "Station badge" },
  "layers": { "images": { "imageSource": "data", "imageWidth": 56, "imageHeight": 56, "allowSelection": "no", "zIndex": 430 } } }
```

- `imageConfiguration.imageWidth` / `imageHeight` are the drawn size in pixels; the SVG is rasterised at that size,
  so match its viewBox aspect. Both bind per row (`bindings`) for markers sized by value.
- `imageRotation` (degrees), `pitchAlignment` (`viewport`, the default, keeps a badge standing up facing the reader
  on a tilted map; `map` lays it flat), `rotationAlignment` (`map` turns it with the map), `transparency`,
  `offsetOverlapping` (spreads badges that share a point).
- **`allowSelection: "no"` on summary markers** so a click on a donut does not replace the reader's selection.
- **Highlight is not applied to image markers in Pro.** When another visual highlights the map, the badges stay at
  full strength. The skill writes filter interactions into Pro maps by default (`interactions.md`); keep it that way
  on pages with SVG markers.
- A union table often holds badge rows next to other layers: return `BLANK ()` for rows that are not badges.

**Station donut** - a ring split by status, sized by traffic, the code in the middle:

```
Station badge =
VAR code = SELECTEDVALUE ( stations[code] )
VAR o = CALCULATE ( COUNTROWS ( movements ), movements[status] = "On time" ) + 0
VAR l = CALCULATE ( COUNTROWS ( movements ), movements[status] = "Late" ) + 0
VAR n = o + l
VAR r = MIN ( 26, 9 + 3.2 * SQRT ( n ) )
VAR c = 2 * PI () * r
VAR L1 = DIVIDE ( c * o, n, 0 )
VAR L2 = DIVIDE ( c * l, n, 0 )
RETURN IF ( ISBLANK ( code ) || n = 0, BLANK (),
    "<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64' viewBox='0 0 64 64'>"
    & "<circle cx='32' cy='32' r='" & FORMAT ( r + 3, "0.0" ) & "' fill='#0b1220' fill-opacity='0.85'/>"
    & "<circle cx='32' cy='32' r='" & FORMAT ( r, "0.0" ) & "' fill='none' stroke='#2E9E5B' stroke-width='5'"
    & " stroke-dasharray='" & FORMAT ( L1, "0.00" ) & " " & FORMAT ( c, "0.00" ) & "' transform='rotate(-90 32 32)'/>"
    & "<circle cx='32' cy='32' r='" & FORMAT ( r, "0.0" ) & "' fill='none' stroke='#D64545' stroke-width='5'"
    & " stroke-dasharray='" & FORMAT ( L2, "0.00" ) & " " & FORMAT ( c, "0.00" ) & "' stroke-dashoffset='" & FORMAT ( -L1, "0.00" )
    & "' transform='rotate(-90 32 32)'/>"
    & "<text x='32' y='36' text-anchor='middle' font-family='Segoe UI, Arial' font-weight='700' font-size='10' fill='#ffffff'>"
    & code & "</text></svg>" )
```

**Percentage badge with a change arrow:**

```
Route badge =
VAR p = [On-time %] * 100
VAR d = [On-time change vs LY (pts)]
VAR c = IF ( p >= 80, "#2E9E5B", IF ( p >= 65, "#D9A13B", "#D64545" ) )
VAR arrow = IF ( ISBLANK ( d ), "", IF ( d >= 0, UNICHAR ( 9650 ), UNICHAR ( 9660 ) ) & FORMAT ( ABS ( d ), "0" ) )
RETURN IF ( ISBLANK ( p ), BLANK (),
    "<svg xmlns='http://www.w3.org/2000/svg' width='72' height='24' viewBox='0 0 72 24'>"
    & "<rect x='1' y='1' width='70' height='22' rx='11' fill='#0b1220' fill-opacity='0.92' stroke='" & c & "' stroke-width='1.6'/>"
    & "<text x='8' y='17' font-family='Segoe UI, Arial' font-weight='700' font-size='12' fill='" & c & "'>" & FORMAT ( p, "0" ) & "%</text>"
    & "<text x='42' y='17' font-family='Segoe UI, Arial' font-weight='700' font-size='10' fill='" & IF ( d >= 0, "#2E9E5B", "#D64545" ) & "'>"
    & arrow & "</text></svg>" )
```

Draw it at `imageWidth: 72, imageHeight: 24` so the pill is not squashed.

## 3. Images at the ends of lines

**Origin-destination lines** (the `lines` layer: `lat`/`lon` to `destLat`/`destLon`) take an image at either end:

| Property | Meaning |
|---|---|
| `linesConfiguration.imageAtOrigin` / `imageAtDestination` | the image (raw SVG, `data:` or `https://`); bind to a measure or a column per row |
| `originImageWidth` / `originImageHeight`, `destinationImageWidth` / `destinationImageHeight` | drawn size in pixels (default 30) |
| `originImageRotation` / `destinationImageRotation` | degrees, per row |
| `originImageTransparency` / `destinationImageTransparency` | 0-100 |

```jsonc
"layers": { "lines": { "linesBehavior": "shortest", "destinationImageWidth": 72, "destinationImageHeight": 24 } },
"bindings": [ { "object": "linesConfiguration", "property": "imageAtDestination", "measure": "Route badge" } ]
```

A status badge at each route's destination this way needs no separate badge rows.

**WKT `LINESTRING` rows** take an image at the first and the last point (`MULTILINESTRING`: the first part's ends):

| Property | Meaning |
|---|---|
| `wktConfiguration.startImage`, `startImageWidth` / `startImageHeight` / `startImageRotation`, `startImagePitchAlignment` | the image at the first point |
| `wktConfiguration.imageAtDestination`, `imageWidth` / `imageHeight` / `imageRotation`, `imageAtDestinationPitchAlignment` | the image at the last point (`imageWidth`/`imageHeight`/`imageRotation` also size POINT rows shown as images) |

The pitch alignments are `map` (default; lies flat on a tilted map) or `viewport` (stands up facing the reader).
The rotation properties bind per row, so a vehicle drawn at the head of its flown-so-far track can turn with a
`heading` column:

```jsonc
"wkt": "track_wkt",
"layers": { "wkt": { "outlineWidth": 2.4, "fillTransparency": 100, "imageWidth": 26, "imageHeight": 26 } },
"bindings": [
  { "object": "wktConfiguration", "property": "imageAtDestination", "measure": "Aircraft icon" },
  { "object": "wktConfiguration", "property": "imageRotation", "column": "heading", "agg": "min" }
]
```

Check the rotation direction against one aircraft whose heading you know before trusting the rest. Polygon and point
rows ignore the line-end images.

Images at line ends select like the line they belong to and follow its `allowSelection`.
