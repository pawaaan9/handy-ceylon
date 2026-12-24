import type { PartOfDay } from "@/lib/dates";

/**
 * A flat Sri Lankan landscape for the top of the dashboards: tea hills,
 * Sigiriya, palms and a road, with a tuk-tuk placed along it by `progress`
 * (0 to 1). Solid brand colours only. The sky's own colour is the box behind it.
 */
type Scene = "home" | "work" | "city";
type Point = readonly [x: number, y: number];

const mix = (a: string, percent: number, b: string) => `color-mix(in oklab, var(--${a}) ${percent}%, ${b.startsWith("#") ? b : `var(--${b})`})`;
const paint = {
  farHill: mix("chart-4", 55, "navy"),
  farHillShade: mix("chart-4", 38, "navy"),
  rock: "var(--clay)",
  rockShade: mix("clay", 70, "navy"),
  tea: "var(--leaf)",
  teaShade: mix("leaf", 78, "navy"),
  front: mix("leaf", 60, "navy"),
  palm: mix("leaf", 42, "navy"),
  trunk: mix("clay", 50, "navy"),
  road: "var(--sand)",
  roadShade: "var(--sand-strong)",
  wall: "var(--sand)",
  wallShade: "var(--sand-strong)",
  roof: "var(--urgent)",
  roofShade: mix("urgent", 75, "navy"),
  glass: "var(--chart-4)",
  dark: "var(--navy)",
};

const road: readonly Point[] = [
  [96, 246],
  [150, 234],
  [204, 230],
  [252, 220],
  [296, 206],
  [340, 201],
  [392, 194],
];

function onRoad(progress: number): Point {
  const parts = road.slice(1).map((to, i) => ({ from: road[i], to, length: Math.hypot(to[0] - road[i][0], to[1] - road[i][1]) }));
  let left = Math.min(1, Math.max(0, progress)) * parts.reduce((sum, p) => sum + p.length, 0);
  for (const { from, to, length } of parts) {
    if (left <= length) return [from[0] + ((to[0] - from[0]) * left) / length, from[1] + ((to[1] - from[1]) * left) / length];
    left -= length;
  }
  return road[road.length - 1];
}

const suns: Record<PartOfDay, Point> = { morning: [250, 78], afternoon: [330, 44], evening: [214, 118], night: [404, 48] };

function Sky({ time }: { time: PartOfDay }) {
  const [x, y] = suns[time];
  return (
    <>
      {time === "night"
        ? [[176, 40], [222, 74], [268, 30], [318, 62], [352, 24], [452, 92], [196, 112], [292, 100]].map(([sx, sy]) => (
            <rect key={`${sx}-${sy}`} x={sx} y={sy} width="3" height="3" fill="white" opacity="0.6" />
          ))
        : null}
      <circle cx={x} cy={y} r="24" fill={time === "night" ? "var(--sand)" : time === "evening" ? "var(--urgent)" : "var(--sand-strong)"} />
      {time === "night" ? <circle cx={x + 10} cy={y - 7} r="20" fill="var(--scene-sky)" /> : null}
      <g fill="white" className="anim-drift">
        <rect x="286" y="84" width="70" height="12" rx="3" opacity="0.16" />
        <rect x="304" y="74" width="36" height="12" rx="3" opacity="0.16" />
        <rect x="176" y="58" width="48" height="10" rx="3" opacity="0.12" />
        <rect x="410" y="104" width="54" height="10" rx="3" opacity="0.12" />
      </g>
      {time !== "night" ? (
        <g fill="none" stroke="white" strokeWidth="2" opacity="0.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="m368 60 6 4 6-4M388 72l5 3 5-3" />
        </g>
      ) : null}
    </>
  );
}

const Palm = ({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) => (
  <g transform={`translate(${x} ${y}) scale(${scale})`}>
    <path d="M-2 0C-1-16 1-28 6-40l3 1C5-27 3-15 3 0Z" fill={paint.trunk} />
    <path d="M7-40c-10-7-20-5-26 4 9-3 17-2 26-4ZM7-40C2-51-8-55-18-52c9 3 16 6 25 12ZM7-40c2-12 11-18 21-17-8 4-14 9-21 17ZM7-40c10-6 21-3 26 6-9-4-17-4-26-6ZM7-40c7 3 12 10 12 19-4-7-8-12-12-19Z" fill={paint.palm} />
    <rect x="3" y="-40" width="5" height="5" rx="1.5" fill="var(--urgent)" />
  </g>
);

const House = ({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) => (
  <g transform={`translate(${x} ${y}) scale(${scale})`}>
    <rect x="0" y="-30" width="34" height="30" fill={paint.wall} />
    <rect x="34" y="-30" width="24" height="30" fill={paint.wallShade} />
    <polygon points="-6,-30 14,-52 48,-52 34,-30" fill={paint.roof} />
    <polygon points="34,-30 48,-52 64,-30" fill={paint.roofShade} />
    <rect x="7" y="-19" width="10" height="19" fill={paint.dark} />
    <rect x="21" y="-20" width="8" height="8" fill={paint.glass} />
    <rect x="42" y="-20" width="8" height="8" fill={paint.glass} />
  </g>
);

const TukTuk = ({ at: [x, y] }: { at: Point }) => (
  <g transform={`translate(${x} ${y})`}>
    <g className="anim-drive">
      <g className="anim-bob">
        <path d="M-20-6v-20q0-3 3-3h22q3 0 4 3l7 14 4 2q3 2 3 4Z" fill="var(--urgent)" />
        <path d="M-17-24h19l6 12h-25Z" fill="var(--sand)" />
        <rect x="-8" y="-24" width="3" height="12" fill="var(--urgent)" />
        <rect x="-21" y="-30" width="28" height="4" rx="1" fill={paint.dark} />
        <rect x="-20" y="-10" width="43" height="3" fill={paint.roofShade} />
        {/* the toolbox on the roof */}
        <rect x="-15" y="-37" width="14" height="7" rx="1" fill="white" />
        <rect x="-11" y="-40" width="6" height="3" fill="none" stroke="white" strokeWidth="1.5" />
        <rect x="20" y="-10" width="3" height="3" fill="white" />
      </g>
      {[-11, 14].map((wheel) => (
        <g key={wheel}>
          <circle cx={wheel} cy="-4" r="5" fill={paint.dark} stroke="white" strokeWidth="1.5" />
          <circle cx={wheel} cy="-4" r="1.5" fill="white" />
        </g>
      ))}
    </g>
  </g>
);

const Pin = ({ x, y, fill = "var(--urgent)" }: { x: number; y: number; fill?: string }) => (
  <g transform={`translate(${x} ${y})`}>
    <path d="M0 0-9-13v-13h18v13Z" fill={fill} />
    <rect x="-4" y="-22" width="8" height="8" fill="white" />
  </g>
);

const Sigiriya = () => (
  <g transform="translate(34 6)">
    <polygon points="138,216 150,150 168,122 236,118 252,142 262,216" fill={paint.rock} />
    <polygon points="212,119 236,118 252,142 262,216 226,216" fill={paint.rockShade} />
    <polygon points="164,128 168,122 236,118 243,129 216,124 190,130" fill={paint.tea} />
  </g>
);

const Skyline = () => (
  <>
    {/* the Lotus Tower and Colombo's blocks */}
    <rect x="227" y="98" width="8" height="118" fill={paint.wallShade} />
    <polygon points="212,98 250,98 240,76 222,76" fill="var(--urgent)" />
    <polygon points="222,76 240,76 236,64 226,64" fill="var(--sand)" />
    <rect x="229.5" y="38" width="3" height="26" fill="var(--sand)" />
    {(
      [
        [166, 142, 34],
        [262, 128, 30],
        [298, 152, 40],
        [430, 118, 34],
      ] as const
    ).map(([x, y, width]) => (
      <g key={x}>
        <rect x={x} y={y} width={width} height={216 - y} fill={paint.farHill} />
        <rect x={x + width * 0.62} y={y} width={width * 0.38} height={216 - y} fill={paint.farHillShade} />
        {[0, 1, 2, 3].map((row) => (
          <rect key={row} x={x + 5} y={y + 8 + row * 13} width={width * 0.62 - 10} height="4" fill="var(--sand-strong)" opacity={row % 2 ? 0.45 : 0.9} />
        ))}
      </g>
    ))}
  </>
);

export function CeylonScene({ scene, time, progress = null, className }: { scene: Scene; time: PartOfDay; progress?: number | null; className?: string }) {
  return (
    <svg viewBox="0 0 480 260" preserveAspectRatio="xMaxYMax slice" className={className} aria-hidden="true">
      <Sky time={time} />
      <polygon points="150,260 292,132 356,176 422,112 480,160 480,260" fill={paint.farHill} />
      <polygon points="292,132 356,176 338,260 304,260" fill={paint.farHillShade} />
      <polygon points="422,112 480,160 480,260 440,260" fill={paint.farHillShade} />
      {scene === "city" ? <Skyline /> : <Sigiriya />}

      {/* terraced tea */}
      <path d="M40 260c50-40 116-62 224-54s156-20 216-16v70Z" fill={paint.tea} />
      <g fill="none" stroke={paint.teaShade} strokeWidth="3" strokeLinecap="round">
        <path d="M150 226c40-10 84-12 124-9s86-10 120-15" opacity="0.8" />
        <path d="M414 206c24-5 44-6 66-5M404 216c26-5 52-6 76-5" />
      </g>
      {scene === "work" ? (
        <>
          <Palm x={296} y={206} scale={0.8} />
          <Palm x={450} y={200} />
        </>
      ) : null}
      <Palm x={176} y={228} scale={0.9} />
      <House x={398} y={198} scale={scene === "city" ? 0.8 : 1} />
      {scene === "city" ? <House x={318} y={206} scale={0.62} /> : null}
      {scene === "home" ? <Palm x={468} y={202} scale={0.95} /> : null}

      {/* the road, and the front slope it runs over */}
      <path d="M0 260c70-22 150-20 250-34s150-26 230-26v60Z" fill={paint.front} />
      <polyline points={road.map((p) => p.join(",")).join(" ")} fill="none" stroke={paint.road} strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
      <polyline points={road.map((p) => p.join(",")).join(" ")} fill="none" stroke={paint.roadShade} strokeWidth="1.5" strokeDasharray="7 7" />
      <path d="M150 260c90-20 210-30 330-32v32Z" fill={paint.palm} />
      {[
        [252, 244],
        [326, 236],
        [448, 230],
      ].map(([x, y]) => (
        <path key={x} d={`M${x - 9} ${y + 6}q9-16 18 0Z`} fill={paint.tea} />
      ))}

      {progress === null ? null : <Pin x={416} y={144} fill={progress >= 1 ? "var(--leaf)" : "var(--urgent)"} />}
      <TukTuk at={onRoad(progress ?? (scene === "city" ? 0.45 : 0.2))} />
    </svg>
  );
}

/** Rooftops and palms along the bottom edge of a page's header box. */
export function HeaderSkyline({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 300 80" preserveAspectRatio="xMaxYMax meet" className={className} aria-hidden="true">
      <g fill="currentColor">
        <path d="M0 80c40-16 78-20 118-14s86-14 182-10v24Z" opacity="0.5" />
        <path d="M58 70 66 42l8-10h32l9 10 9 28Z" opacity="0.7" />
        <path d="M146 44 160 28h30l14 16Zm6 2h46v20h-10V54h-10v12h-26ZM212 48l10-11h20l10 11Zm5 2h30v13h-8v-8h-7v8h-15Z" />
        <path d="M262 62c1-11 2-19 6-27l2 1c-3 8-4 15-4 26ZM269 35c-7-5-14-3-18 3 6-2 12-1 18-3ZM269 35c-3-8-10-11-17-9 6 2 11 5 17 9ZM269 35c1-8 8-13 15-12-6 3-10 7-15 12ZM269 35c7-4 15-2 18 4-6-3-12-2-18-4Z" />
        <path d="M0 80c70-12 150-16 300-14v14Z" />
      </g>
    </svg>
  );
}
