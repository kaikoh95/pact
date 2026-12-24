// What is drawn at any moment of the story. "t" is story time and stops at the question. "now" keeps the light moving.
import { HUE, KIND } from "./light.ts"
import type {
  Avatar,
  AvatarOptions,
  LabelOptions,
  Light,
  Mote,
  RibbonOptions,
  Tint,
} from "./light.ts"
import { clamp, curve, mix, pop, random, smooth, soft, strand, swell } from "./path.ts"
import type { Curve, Point, Sample } from "./path.ts"
import { HOLD, RETURN } from "./story.ts"
import type { Rect, View } from "./story.ts"

// Where an avatar waits to be picked: its feet, and the side of its picture.
export type Place = Point & { size: number }
export type Places = Record<Avatar, Place>
// The view, half its width in the world, and where the words are from its middle, in pixels.
export type SceneView = View & { half: number; word: Point }
interface Moving {
  t: number
  T: number
  path: Curve
  motes?: number
}
interface Move extends Moving {
  size: number
  from?: number
  wide?: number
  born?: boolean
  gone?: boolean
  pose?: string
  leaving?: string
}
type Traveller = ReturnType<typeof traveller>

// Where things stand, in the story's world. Pictures are placed by their middle.
const HOME: Point = [700, 1000],
  PALM: Point = [313, 748],
  ORBS: [Point, Point, Point] = [
    [1030, 600],
    [1080, 765],
    [1030, 930],
  ]
const PERSON = [179, 794, 476] as const,
  MAC: Rect = [1589, 735, 868, 578.5],
  SCREEN: Rect = [1236.5, 515, 701.8, 432.1],
  HOUSE: Rect = [3213.5, 748.6, 990.7, 660.5]
const BEN: Point = [2160, 1000],
  ANA: Point = [2470, 1000],
  FRIEND = 440,
  GATE: Rect = [2790, 660, 95, 320],
  STEP: Point = [3194, 916],
  CARD = [404, 600, 276] as const
const page = (x: number, y: number): Point => [
    SCREEN[0] + (x * SCREEN[2]) / 1600,
    SCREEN[1] + (y * SCREEN[3]) / 984,
  ],
  UNIT = SCREEN[2] / 1600

// The small avatar's home on the Mac's screen: its top is exactly on the shop window's top edge.
const WINDOW_TOP = 46,
  ROUND = 82,
  [CX, CY] = page(800, WINDOW_TOP + ROUND),
  R = ROUND * UNIT
const add = (i: number): Rect => [90 + i * 507.33, 812, 268, 74],
  beside = (i: number) => page(add(i)[0] + 352, 894)
// The checkout that follows the shop: its three boxes, and where and when each digit goes in.
const PANEL: Rect = [...page(800, 232), 580 * UNIT, 706 * UNIT],
  FIELDS = (
    [
      [836, 470, 508],
      [836, 632, 242],
      [1102, 632, 242],
    ] as [number, number, number][]
  ).map(([x, y, w]): Rect => [...page(x, y), w * UNIT, 84 * UNIT])
const DIGITS = [
  ...Array.from({ length: 16 }, (_, i): [number, number, number] => [
    877 + 25 * i + 17 * Math.floor(i / 4),
    512,
    16.35 + i * 0.07,
  ]),
  ...[0, 1, 2, 3].map((i): [number, number, number] => [
    881 + 27 * i + 24 * Number(i > 1),
    674,
    17.55 + i * 0.083,
  ]),
  ...[0, 1, 2].map((i): [number, number, number] => [1147 + 27 * i, 674, 17.95 + i * 0.1]),
].map(([x, y, t]): [number, number, number] => [...page(x, y), t])

// Water sits low and wide, so it is drawn smaller and its light is lower down than the others'.
export const SHARE: Record<Avatar, number> = { fire: 1, water: 0.917, grass: 1 }
const BELLIES: Record<Avatar, Point> = { fire: [700, 864], water: [700, 918], grass: [700, 868] }
const wishTo = (b: Point) =>
  curve([313, 706], [338, 660], [410, 668], [500, 768], [600, b[1] - 14], b)
const streamsFrom = (b: Point) => [
  curve(
    b,
    [b[0] + 104, b[1] - 50],
    [b[0] + 206, b[1] - 170],
    ORBS[0],
    [1130, 612],
    [1200, 668],
    [1290, 700],
  ),
  curve(
    b,
    [b[0] + 122, b[1] - 8],
    [b[0] + 250, b[1] - 62],
    ORBS[1],
    [1166, 752],
    [1226, 748],
    [1290, 748],
  ),
  curve(
    b,
    [b[0] + 104, b[1] * 0.4 + 930 * 0.6],
    [b[0] + 210, 952],
    ORBS[2],
    [1130, 900],
    [1200, 830],
    [1290, 800],
  ),
]
// One path from the Mac to the doorstep. The lamp rides it, and the three streams braid along it, straight through the ring.
const ROAD: Point[] = [
    [1925, 652],
    [2010, 592],
    [2130, 526],
    [2300, 478],
    [2470, 494],
    [2630, 575],
    [2720, 632],
    [2790, 650],
    [2880, 652],
    [2985, 690],
    [3095, 785],
    [3194, 890],
  ],
  WHOLE = curve(...ROAD)
const alongX = (path: Curve, x: number) => {
  let lo = 0,
    hi = path.length
  for (let i = 0; i < 14; i++) {
    const m = (lo + hi) / 2
    if (path.at(m)[0] < x) lo = m
    else hi = m
  }
  return lo
}
const joining = (x: number, turns: number, phase: number, ...first: Point[]) =>
  curve(...first, ...strand(WHOLE, { from: alongX(WHOLE, x), swing: 23, turns, phase, every: 46 }))
const BRAID = [
  curve(...strand(WHOLE, { swing: 23, turns: 3.3, phase: 0, every: 46 })),
  joining(2400, 2.2, 2.4, [2160, 880], [2150, 770], [2164, 660], [2214, 562], [2300, 502]),
  joining(
    2716,
    1.3,
    4.4,
    [2470, 880],
    [2464, 780],
    [2476, 696],
    [2518, 634],
    [2586, 606],
    [2652, 612],
  ),
]
const REST = 2724,
  THROUGH = curve([REST, 634], [2790, 650], [2880, 652], [2968, 680]),
  RIDE = curve(page(896, 328), [1730, 640], [1880, 604], ...ROAD.slice(1, 6), [REST, 634])
const PEBBLES = (
  [
    ["fire", 182.5],
    ["water", 281],
    ["grass", 378],
  ] as [Avatar, number][]
).map(([kind, y]): [Avatar, number, number] => [
  kind,
  CARD[0] - (50 * CARD[2]) / 512,
  CARD[1] + ((y - 256) * CARD[2]) / 512,
])

const RISE: Record<Avatar, number> = { fire: 0.4, water: 0.29, grass: 0.42 },
  WHITE = [1, 1, 1]
const blink = (now: number, seed: number) =>
  Math.max(0, 1 - Math.abs(((now + seed * 1.7) % 4.3) - 0.1) / 0.09) ** 0.6

// Small pieces that leave a moving stream: embers rise, droplets fall, leaves turn.
function pieces(m: Moving, kind: Tint, t: number, wide: number) {
  const list: Mote[] = [],
    id = KIND[kind],
    n = m.motes ?? 34
  for (let i = 0; i < n; i++) {
    const r = (k: number) => random(i * 7.3 + k * 19.1 + m.t * 3.7),
      k = (i + 0.5 * r(1)) / n,
      born = m.t + m.T * (0.1 + 0.84 * k),
      life = 0.34 + 0.42 * r(2),
      age = (t - born) / life
    if (age <= 0 || age >= 1) continue
    const [x, y, dx, dy] = m.path.at(m.path.length * smooth(0.05 + 0.93 * k)),
      side = (r(3) - 0.5) * 2,
      s = age * life,
      away =
        wide * (id ? 0.3 + 0.9 * r(4) : 1.15 + 1.3 * r(4)) * (id ? side : Math.sign(side)) +
        30 * side * s
    let px = x - dy * away,
      py = y + dx * away,
      size
    if (id === 0) {
      px += 6 * Math.sin(s * 14 + i)
      py -= 70 * s * (0.5 + r(5))
      size = (3.4 + 3.8 * r(6)) * (1 - age) ** 0.7
    } else if (id === 1) {
      py += -36 * r(5) * s + 160 * s * s
      size = (3.2 + 4 * r(6)) * (1 - age * 0.6)
    } else if (id === 2) {
      px += 9 * Math.sin(s * 9 + i)
      py += 26 * s
      // oxlint-disable-next-line oxc/approx-constant -- Math.PI would change the built numbers, and four places are plenty for a leaf
      size = (6 + 5.5 * r(6)) * Math.sin(3.1416 * Math.min(1, age * 1.15 + 0.12))
    } else {
      py -= 22 * s
      size = (2.6 + 2.8 * r(6)) * (1 - age)
    }
    list.push([px, py, size * 1.7, Math.min(1, (1 - age) * 1.8), id, age, i + s * 5])
  }
  return list
}
// A burst in every direction, for a landing or a pop.
function burst(x: number, y: number, kind: Tint, s: number, n = 18, far = 90): Mote[] {
  if (s <= 0 || s > 0.9) return []
  const id = KIND[kind]
  return Array.from({ length: n }, (_, i): Mote => {
    const a = (i / n) * 6.2832 + random(i + x),
      r = far * (0.45 + 0.55 * random(i * 3.1)) * (1 - Math.exp(-4 * s))
    return [
      x + Math.cos(a) * r,
      y + Math.sin(a) * r * 0.8 + 60 * s * s,
      (3 + 4 * random(i * 5.7)) * (1 - s / 0.9) * 1.6,
      1 - s / 0.9,
      id,
      s,
      a + s * 4,
    ]
  })
}

// An avatar on the move: it pours into a stream, crosses, and gathers again.
// Each move leaves at t, takes T, and ends at "size". "born" arrives from nowhere, and "gone" doesn't gather at the end.
function traveller(kind: Avatar, moves: Move[]) {
  const rise = RISE[kind]
  return (L: Light, t: number, look: AvatarOptions = {}) => {
    const m = moves.findLast(n => t >= n.t),
      next = moves.find(n => n.t > t)
    if (!m) return null
    const p = (t - m.t) / m.T,
      len = m.path.length,
      [ex, ey, edx, edy] = m.path.at(len),
      size = m.size,
      from = m.from ?? size,
      wide = m.wide ?? 11,
      head = smooth(p * 0.98 + 0.02) * len,
      tail = smooth((p - 0.34) / 1.12) * len
    if (p < 1.5)
      L.ribbon(
        m.path,
        tail,
        Math.min(head, len - wide * 0.5),
        kind,
        wide * (1 - 0.35 * soft(p, 0.95, 1.45)),
        { alpha: (p < 1 ? 1 : 1 - soft(p, 1.1, 1.46)) * smooth(p / 0.06), drop: p < 0.5 },
      )
    if (p < 0.36 && !m.born) {
      // the body pours into the stream it has just started
      const k = smooth(p / 0.36),
        [x, y, dx, dy] = m.path.at(len * 0.14 * k),
        s = from * (1 - 0.82 * k)
      L.avatar(kind, x, y + s * rise, s, {
        along: Math.atan2(dy, dx),
        pull: 1 + 1.1 * k,
        heat: 0.8 * soft(k, 0.1, 0.75),
        alpha: 1 - soft(k, 0.7, 1),
        pose: m.leaving,
      })
    }
    if (p < 3) L.motes(pieces(m, kind, t, wide))
    const g = t - (m.t + m.T * 0.82)
    if (g <= 0 || m.gone) return null
    const [bx, by] = m.path.at(Math.max(head, len - size * 0.5)),
      k = pop(g),
      wob = 0.11 * Math.exp(-7.5 * g) * Math.sin(20 * g),
      ready = next ? soft(t, next.t - 0.16, next.t) : 0,
      settled = soft(g, 0, 0.3)
    if (!next || t < next.t)
      L.avatar(
        kind,
        mix(bx, ex, settled),
        mix(by, ey, settled) + size * rise * Math.min(1, k),
        size * Math.max(k, 0.02),
        {
          pull: 1 + 0.85 * Math.exp(-15 * g),
          along: Math.atan2(edy, edx),
          heat: Math.exp(-13 * g),
          sx: (1 + wob) * (1 + 0.07 * ready),
          sy: (1 - wob) * (1 - 0.1 * ready),
          pose: m.pose,
          alpha: Math.min(1, g / 0.05),
          ...look,
        },
      )
    return k
  }
}
// Paths for travellers run through the middle of the body, so a place given by its feet is lifted by this much.
const chest = (kind: Avatar, [x, y]: Point, size: number): Point => [x, y - size * RISE[kind]]

export function createScene(
  L: Light,
  own: Avatar,
  slots: Partial<Places> | null | undefined,
  called: string | undefined,
) {
  const Y = HOLD,
    visit: Point = [3340, 952],
    BIG = 650 * SHARE[own],
    BELLY = BELLIES[own],
    WISH = wishTo(BELLY),
    STREAMS = streamsFrom(BELLY)
  const [ben, ana] = (["water", "fire", "grass"] as Avatar[]).filter(k => k !== own) as [
      Avatar,
      Avatar,
    ],
    mid = (kind: Avatar, feet: Point, size: number) => chest(kind, feet, size)
  const small = R * 2.34,
    out = 246 * UNIT,
    circle: Point = [CX, CY + R * 0.97 - small * RISE[own]],
    spot = (i: number) => mid(own, beside(i), out)
  const start = slots?.[own],
    leave = (kind: Avatar): Move[] => {
      const s = slots![kind]!,
        a = mid(kind, s, s.size)
      return [
        {
          t: 0,
          T: 0.95,
          path: curve(
            a,
            [a[0] + 260, a[1] - 190],
            [a[0] + 900, a[1] - 330],
            [a[0] + 1700, a[1] - 300],
          ),
          size: s.size,
          wide: 24,
          motes: 60,
          gone: true,
        },
      ]
    }
  const near = start && Math.hypot(start[0] - HOME[0], start[1] - HOME[1]) < 200
  const self =
    start &&
    !near &&
    traveller(own, [
      {
        t: 0,
        T: 0.9,
        path: curve(
          mid(own, start, start.size),
          [mix(start[0], HOME[0], 0.5), start[1] - start.size * 0.62],
          mid(own, HOME, BIG),
        ),
        size: BIG,
        from: start.size,
        wide: 26,
        motes: 60,
      },
    ])
  // Only those who were waiting there leave.
  const gone = start
    ? [ben, ana].filter(kind => slots![kind]).map(kind => traveller(kind, leave(kind)))
    : []
  // Its ways out from the round window keep to the gaps between the lamps, so neither it nor its line runs over a word.
  const big = 640 * UNIT * SHARE[own],
    desk = mid(own, page(530, 930), big),
    toDesk = [page(690, 214), page(590, 330), page(540, 480)]
  const ways: [Curve, Curve, Curve] = [
    curve(
      circle,
      page(905, 206),
      page(1180, 228),
      page(1440, 234),
      page(1566, 330),
      page(1572, 620),
      page(1540, 780),
      spot(2),
    ),
    curve(
      circle,
      page(930, 212),
      page(1036, 290),
      page(1054, 430),
      page(1054, 680),
      page(1030, 790),
      spot(1),
    ),
    curve(circle, ...toDesk, desk),
  ]
  const trips: Move[] = [
      {
        t: 10.5,
        T: 0.62,
        from: small,
        path: ways[0],
        size: out,
        pose: "reach",
        leaving: "working",
      },
      {
        t: 12.85,
        T: 0.5,
        path: curve(spot(2), page(1330, 936), page(1190, 940), page(1050, 916), spot(1)),
        size: out,
        pose: "reach",
        leaving: "reach",
      },
      {
        t: 14.5,
        T: 0.55,
        path: curve(spot(1), page(860, 750), page(690, 690), desk),
        size: big,
        leaving: "reach",
      },
      {
        t: 19.15,
        T: 0.52,
        path: curve(desk, ...toDesk.toReversed(), circle),
        size: small,
        gone: true,
      },
    ],
    onScreen = traveller(own, trips)
  // The line follows the back of the avatar when it leaves, swings across with it from one place to the next, and is drawn in again as it comes home.
  function tie(t: number) {
    const i = trips.findLastIndex(trip => t >= trip.t)
    if (i < 0) return
    const { t: from, T, path } = trips[i]!,
      p = (t - from) / T,
      gone = p < 0.36 ? 0.14 * smooth(p / 0.36) : mix(0.14, 1, smooth((p - 0.36) / 0.64)),
      before = ways[i - 1],
      after = ways[i]
    // From the edge of the round window to a distance along the way.
    const line = (way: Curve, to: number) => {
      let from = R * 0.5
      while (
        from < to &&
        Math.hypot(
          ...way
            .at(from)
            .slice(0, 2)
            .map((v, j) => v - [CX, CY][j]!),
        ) < R
      )
        from += 1
      if (to > from) L.ribbon(way, from, to, `${own}-line`, 1.5, { even: 1 })
    }
    if (!before) return line(after!, after!.length * gone)
    if (!after) return line(before, before.length * (1 - smooth(p * 0.98 + 0.02)))
    if (p >= 1) return line(after, after.length)
    const dots = Array.from({ length: 15 }, (_, n): Point => {
        const [a, b] = [before, after].map(way => way.at((way.length * n) / 14)) as [Sample, Sample]
        return [mix(a[0], b[0], gone), mix(a[1], b[1], gone)]
      }),
      end = path.at(path.length * gone),
      pull = [0, 1].map(j => end[j]! - dots[14]![j]!)
    const swung = curve(
      ...dots.map((dot, n) => dot.map((v, j) => v + pull[j]! * (n / 14) ** 3) as Point),
    )
    line(swung, swung.length)
  }
  const friends = (
    [
      [
        ben,
        BEN,
        19.8,
        [
          [2860, 250],
          [2600, 330],
          [2300, 560],
        ],
      ],
      [
        ana,
        ANA,
        20.1,
        [
          [3000, 330],
          [2800, 380],
          [2580, 620],
        ],
      ],
    ] as [Avatar, Point, number, Point[]][]
  ).map(([kind, at, t, way]): [Avatar, Point, Traveller] => [
    kind,
    at,
    traveller(kind, [
      {
        t,
        T: 0.8,
        path: curve(...way, mid(kind, at, FRIEND)),
        size: FRIEND,
        born: true,
        wide: 22,
        motes: 60,
      },
    ]),
  ])
  // Ana's Pact sends a small one of itself to look at the parcel, the way yours works on the Mac's screen.
  const visitor = traveller(ana, [
    {
      t: Y + 4.1,
      T: 0.95,
      path: curve(
        [2480, 820],
        [2600, 730],
        [2790, 650],
        [2990, 660],
        [3200, 770],
        mid(ana, visit, 236),
      ),
      size: 236,
      born: true,
      wide: 18,
      motes: 60,
    },
  ])
  const hue = HUE[own],
    kinds = [own, ben, ana]

  // A stream that stays once it has arrived.
  const stream = (
    path: Curve,
    t: number,
    from: number,
    T: number,
    kind: string,
    wide: number,
    o: RibbonOptions & { limit?: number } = {},
  ) => {
    const p = (t - from) / T
    if (p > 0)
      L.ribbon(path, 0, Math.min(path.length * smooth(p), o.limit ?? 1e9), kind, wide, {
        even: soft(p, 0.9, 1.5),
        ...o,
      })
  }
  const cast = (x: number, y: number, w: number, h: number, k: number, dark: boolean) =>
    L.pool(x, y, w, h, (dark ? 0.5 : 0.19) * k, dark ? [0, 0, 0] : [0.45, 0.27, 0.22])

  function person(t: number, dark: boolean, there: number) {
    cast(196, 1006, 200, 20, there, dark)
    L.picture("person", PERSON[0], PERSON[1], PERSON[2], PERSON[2], {
      alpha: there,
      dim: dark ? 0.93 : 1,
    })
    L.pool(PALM[0], PALM[1] - 14, 74, 62, 0.75 * swell(t, 0.9, 1.7, 2.2, 2.7), HUE.gold)
    const rise = soft(t, 1.1, 2.1),
      away = soft(t, 2.2, 2.34)
    if (rise > 0 && away < 1)
      L.bead(PALM[0], PALM[1] - 8 - 34 * rise, 17 * pop((t - 1.1) * 1.3), HUE.gold, 1 - away)
  }
  function wish(t: number) {
    const p = (t - 2.2) / 1.7
    if (p <= 0 || p >= 1.25) return
    L.ribbon(
      WISH,
      smooth((p - 0.22) / 0.98) * WISH.length,
      smooth(p) * WISH.length,
      "gold",
      12 * (1 - soft(p, 1, 1.25)),
      { alpha: soft(p, 0, 0.06), drop: p < 0.5 },
    )
    L.motes(pieces({ t: 2.2, T: 1.7, path: WISH, motes: 30 }, "gold", t, 12))
  }

  function avatar(t: number, now: number, dark: boolean) {
    const hit = t - 3.88,
      glad = t - (Y + 12.1),
      jump = (s: number, T = 0.62) => (s > 0 && s < T ? Math.sin((s / T) * Math.PI) : 0),
      arrive = near ? soft(t, 0, 0.7) : 1
    const up =
        jump(hit - 0.16) * 46 +
        jump(glad) * 54 +
        jump(glad - 0.62) * 24 +
        (near ? jump(t, 0.7) * 60 : 0),
      size = mix(near ? start!.size : BIG, BIG, arrive)
    const squash = hit > 0 ? 0.1 * Math.exp(-7 * hit) * Math.sin(20 * hit) : 0,
      working = own === "fire" && t > 4.02 && t < Y + 11.2,
      work = swell(t, 3.95, 4.5, Y + 10.9, Y + 11.2),
      shut = blink(now, 1)
    // The body flares for a moment when the wish lands, and again when the work is done.
    const flare =
      (own === "fire" ? 0.9 : 0.5) *
      Math.max(
        hit > -0.06 ? Math.exp(-(((hit - 0.13) / 0.11) ** 2)) : 0,
        Math.exp(-(((t - Y - 11.2) / 0.1) ** 2)),
      )
    L.pool(HOME[0], 1002, 300, 34, 0.34 * (1 - (0.4 * up) / 60) * (self ? soft(t, 0.5, 1) : 1), hue)
    cast(HOME[0], 1000, 210, 15, (1 - up / 90) * (self ? soft(t, 0.5, 1) : 1), dark)
    if (self && t < 1.5) {
      self(L, t, { blink: shut })
      return
    }
    const x = mix(near ? start![0] : HOME[0], HOME[0], arrive),
      y = mix(near ? start![1] : HOME[1], HOME[1], arrive) - up,
      o = { sx: 1 + squash, sy: 1 - squash, blink: shut, sway: 1, seed: 0.6, heat: flare }
    L.avatar(
      own,
      x,
      y,
      size,
      working ? { ...o, pose: "working", ball: work } : own === "fire" ? o : { ...o, ball: work },
    )
    if (hit > 0 && hit < 0.9)
      L.ripple(
        BELLY[0],
        BELLY[1],
        60 + 560 * (1 - Math.exp(-2.6 * hit)),
        0.34 * (1 - soft(hit, 0.1, 0.9)),
        34,
        hue,
      )
    L.motes(burst(BELLY[0], BELLY[1] - 40, "gold", hit, 26, 260))
  }

  function machines(t: number, now: number, there: number) {
    STREAMS.forEach((path, i) => stream(path, t, 6.35 + i * 0.13, 1.75, own, 13))
    // Its AI looks, picks and gets it sent. Each part wakes with a bounce when its light arrives, then keeps itself busy.
    ORBS.forEach(([x, y], i) => {
      const s = t - 7.0 - i * 0.14,
        lit = soft(s, 0, 0.45),
        hop = s > 0 ? Math.exp(-4.2 * s) * Math.sin(13 * s) : 0,
        r = 60 * (1 + 0.1 * hop),
        by = y + 3 * Math.sin(now * 1.3 + i * 2),
        size = 92 * (1 + 0.34 * hop),
        a = there * (0.62 + 0.38 * lit)
      const round = now * 2.4,
        tap = Math.max(0, Math.sin(now * 2.1)) ** 6,
        [dx, dy, lean] = (
          [
            [5 * Math.cos(round), 4 * Math.sin(round), 0.1 * Math.cos(round)],
            [0, 0, 0.03 * Math.sin(now * 1.7)],
            [0, -7 * tap, 0.07 * tap * Math.sin(now * 19)],
          ] as [number, number, number][]
        )[i]!
      L.orb(x, by, r, lit * (0.88 + 0.12 * Math.sin(now * 2.2 + i * 2.1)), hue, there)
      if (i === 1) L.pool(x - 12, by - 6, 44, 40, 0.55 * lit * there, [1, 0.86, 0.56])
      L.picture(
        ["search", "lamp", "parcel"][i]!,
        x + dx * lit,
        by + 2 + dy * lit - 26 * Math.max(hop, 0),
        size,
        size,
        { alpha: a, lean: lean * lit },
      )
      L.bubble(x, by, r, there)
      if (s > 0 && s < 0.8)
        L.ripple(x, by, 60 + 70 * (1 - Math.exp(-4 * s)), 0.5 * (1 - s / 0.8), 7, hue)
    })
  }

  function mac(t: number, now: number, there: number, dark: boolean) {
    const on = soft(t, 7.9, 8.7),
      [x, y] = [CX, CY]
    L.pool(MAC[0], 728, 620, 400, 0.3 * on, mix3(hue, WHITE, dark ? 0 : 0.35))
    cast(MAC[0], 990, 440, 17, there, dark)
    L.picture("mac", ...MAC, { alpha: there, dim: dark ? 0.9 : 1 })
    const glass: Rect = [SCREEN[0] + SCREEN[2] / 2, SCREEN[1] + SCREEN[3] / 2, SCREEN[2], SCREEN[3]]
    if (dark && on < 1)
      L.picture("shop", ...glass, { alpha: there * 0.9, corner: 11, wash: [0.17, 0.14, 0.18, 1] })
    const paying = soft(t, 14.35, 14.75)
    if (paying < 1)
      L.picture("shop", ...glass, { alpha: there * on, corner: 11, dim: 0.55 + 0.45 * on })
    L.picture("checkout", ...glass, { alpha: there * paying, corner: 11 })
    if (on < 0.02) return
    card(t)
    tie(t)
    const ring = (i: number, a: number, b: number) => {
      const [bx, by] = page(add(i)[0], add(i)[1])
      L.ring(
        bx,
        by,
        add(i)[2] * UNIT,
        add(i)[3] * UNIT,
        37 * UNIT,
        soft(t, a, a + 0.32),
        swell(t, a, a + 0.2, b, b + 0.25),
        hue,
      )
    }
    ring(2, 11.2, 12.7)
    ring(1, 13.45, 14.2)
    const press = t - 14.02
    if (press > 0 && press < 0.7) {
      const [bx, by] = page(add(1)[0] + 134, add(1)[1] + 37)
      L.ripple(bx, by, 14 + 120 * (1 - Math.exp(-4 * press)), 0.55 * (1 - press / 0.7), 6, hue)
    }
    // Whatever is being used is in front, so the window lets the page through while the person asks for the other lamp and while they type.
    const open =
        soft(t, 8.3, 8.8) *
        (1 - 0.66 * (swell(t, 11.95, 12.3, 12.95, 13.3) + swell(t, 15.8, 16.1, 18.45, 18.8))),
      away = swell(t, 10.6, 10.9, 19.5, 19.65)
    L.homeBack(x, y, R, away, hue, open)
    const wake = pop(t - 8.85),
      back = pop(t - 19.58)
    if (t < 10.5 || t > 19.58)
      L.avatar(own, x, y + R * 0.97, small * (t < 10.5 ? wake : back), {
        clip: [x, y, R - 0.5],
        pose: "working",
        ball: 0.9,
        blink: blink(now, 2),
        seed: 2,
      })
    // It shuts its eyes and up come its hands. They stay there until the person is done.
    L.homeFront(x, y, R, hue, open)
    const hiding = t > 15.78 && t < 18.58,
      s = t - (t < 17 ? 15.78 : 18.58),
      wob = s > 0 && s < 0.7 ? 0.09 * Math.exp(-7 * s) * Math.sin(20 * s) : 0
    if (t > 10.4)
      onScreen(L, t, {
        seed: 3,
        blink: Math.max(
          blink(now, 3),
          swell(t, 15.62, 15.76, 15.8, 15.9),
          swell(t, 18.5, 18.57, 18.62, 18.8),
        ),
        lean: -0.07 * swell(t, 15.7, 16.1, 18.5, 18.8),
        ...(wob && { sx: 1 + wob, sy: 1 - wob }),
        ...(hiding && { pose: "hide" }),
      })
  }
  // The person's own part: a gold ring on the box in use, and a bead of gold for each digit.
  function card(t: number) {
    if (t < 16) return
    FIELDS.forEach(([x, y, w, h], i) => {
      const [a, b] = (
        [
          [16.2, 17.45],
          [17.45, 17.88],
          [17.88, 18.4],
        ] as Point[]
      )[i]!
      L.ring(
        x + 4,
        y + 4,
        w - 8,
        h - 8,
        24 * UNIT - 4,
        1,
        swell(t, a, a + 0.14, b, b + 0.2),
        HUE.gold,
      )
    })
    L.ring(...PANEL, 30 * UNIT, soft(t, 18.3, 18.75), swell(t, 18.3, 18.4, 18.9, 19.3), HUE.gold)
    for (const [x, y, from] of DIGITS)
      if (t >= from) L.bead(x, y, 3.7 * pop((t - from) * 1.6), HUE.gold)
  }
  function typing(t: number, view: SceneView) {
    const p = (t - 15.85) / 0.5
    if (p <= 0 || p >= 1.3) return
    const low: Point = [view.x + view.word[0] / view.zoom, view.y + view.word[1] / view.zoom],
      [x, y, w, h] = FIELDS[0]!,
      path = curve(
        low,
        [mix(low[0], x, 0.3), mix(low[1], y, 0.45)],
        [x + w * 0.3, y + h + 26],
        [x + w * 0.1, y + h / 2],
      )
    L.ribbon(
      path,
      smooth((p - 0.22) / 0.98) * path.length,
      smooth(p) * path.length,
      "gold",
      8 * (1 - soft(p, 1, 1.3)),
      { alpha: soft(p, 0, 0.1), drop: p < 0.5 },
    )
    L.motes(pieces({ t: 15.85, T: 0.5, path, motes: 24 }, "gold", t, 8))
  }

  // The person's nudge: a gold drop turns the avatar to the cheaper lamp.
  const NUDGE = {
    t: 11.75,
    T: 0.95,
    path: curve(
      [1120, 560],
      [1230, 476],
      [1500, 452],
      [1780, 478],
      [1910, 620],
      [spot(2)[0] + 14, spot(2)[1] - 20],
    ),
    motes: 26,
  }
  function nudge(t: number, view: SceneView) {
    const { path } = NUDGE,
      p = (t - NUDGE.t) / NUDGE.T
    if (p > 0 && p < 1.25) {
      L.ribbon(
        path,
        smooth((p - 0.22) / 0.98) * path.length,
        smooth(p) * path.length,
        "gold",
        9 * (1 - soft(p, 1, 1.25)),
        { alpha: soft(p, 0, 0.08), drop: p < 0.5 },
      )
      L.motes(pieces(NUDGE, "gold", t, 9))
    }
    const s = t - 12.66
    if (s > 0 && s < 0.7)
      L.ripple(
        spot(2)[0],
        spot(2)[1],
        20 + 110 * (1 - Math.exp(-4 * s)),
        0.7 * (1 - s / 0.7),
        6,
        HUE.gold,
      )
    L.label("“The cheaper one”", 1420, 470 - 6 * soft(t, 11.7, 12.1), 30 / view.zoom, {
      alpha: swell(t, 11.7, 12.05, 13.5, 13.9),
    })
  }

  // The lamp in its bubble. It leaves the screen, rides the stream and waits at the skin.
  const ride = (t: number) => {
    const k = smooth((t - 19.05) / 5.5)
    return RIDE.at(RIDE.length * k)
  }
  function parcel(t: number, now: number) {
    const born = t - 18.5,
      s = t - Y
    if (born <= 0 || s > 2.35) return null
    const [x, y] = s < 0.95 ? ride(t) : THROUGH.at(THROUGH.length * smooth((s - 0.95) / 1.25)),
      bob = 5 * Math.sin(now * 1.9),
      r = 66 * Math.min(1.04, pop(born * 0.8)),
      a = 1 - soft(s, 2.12, 2.3)
    return {
      x,
      y: y + bob,
      draw(cut: number[]) {
        L.pool(x, y + bob, 74, 74, 0.32 * a, [1, 0.82, 0.5])
        L.picture("lamp", x, y + bob, r * 1.95, r * 1.95, {
          alpha: a,
          cut,
          lean: 0.05 * Math.sin(now * 1.4),
        })
        L.bubble(x, y + bob, r * (1 + 0.5 * soft(s, 2.1, 2.3)), a, { cut })
      },
    }
  }

  // Each stream ends just behind the lamp. After the yes they run on to the doorstep, where a check turns them clear.
  function braid(t: number, x: number, side: number) {
    const on = smooth((t - Y - 1) / 1.9),
      clear = soft(t, Y + 6.1, Y + 7.1),
      cut = [GATE[0], side]
    if (side > 0 && on <= 0) return
    BRAID.forEach((path, i) => {
      const held = alongX(path, Math.min(x, REST) - 34),
        limit = mix(held, path.length, on),
        past = side > 0 ? clear : 0
      stream(path, t, [19.1, 21.6, 22.2][i]!, [4.6, 2.4, 2][i]!, kinds[i]!, 12, {
        limit,
        alpha: 1 - past,
        cut,
        even: soft(t, 23.7, 24.9),
      })
      if (past > 0) {
        L.ribbon(path, 0, path.length, kinds[i]!, 12, {
          even: 1,
          alpha: past,
          cut: [GATE[0], 1, -150],
        })
        L.ribbon(path, 0, path.length, "clear", 11, {
          even: 1,
          alpha: past,
          cut: [GATE[0], 1, 150],
        })
      }
    })
  }

  function gate(t: number, now: number, x: number, y: number, there: number) {
    const press =
      soft(t, 23.9, 24.45) *
      (0.45 + 0.55 * Math.exp(-2.4 * Math.max(0, t - 24.45)) + 0.1 * Math.sin(now * 2)) *
      (1 - soft(t, Y + 1, Y + 1.8))
    L.gate(
      ...GATE,
      soft(t, Y + 0.72, Y + 1.7),
      press,
      [Math.min(x, GATE[0]) - GATE[0] + 40, y - GATE[1]],
      t > Y + 0.5 ? HUE.gold : HUE.clear,
      there,
    )
    const s = t - Y - 0.72
    if (s > 0 && s < 1)
      L.ripple(GATE[0], GATE[1], 30 + 360 * (1 - Math.exp(-3 * s)), 0.5 * (1 - s), 9, HUE.gold)
  }

  // The visitor's yes rises from where they pressed it.
  function yes(t: number, view: SceneView) {
    const s = (t - Y) / 0.72
    if (s <= 0 || s >= 1.3) return
    const low: Point = [view.x + view.word[0] / view.zoom, view.y + view.word[1] / view.zoom],
      path = curve(
        low,
        [mix(low[0], GATE[0], 0.35) - 60, mix(low[1], GATE[1], 0.5)],
        [GATE[0] - 18, GATE[1] + 10],
      )
    L.ribbon(
      path,
      smooth((s - 0.22) / 0.98) * path.length,
      smooth(s) * path.length,
      "gold",
      12 * (1 - soft(s, 1, 1.3)),
      { alpha: soft(s, 0, 0.1), drop: s < 0.5 },
    )
    L.motes(pieces({ t: Y, T: 0.72, path, motes: 30 }, "gold", t, 12))
  }

  function world(t: number, now: number, there: number, dark: boolean) {
    const s = t - Y,
      warm = soft(s, 3.0, 3.6)
    cast(HOUSE[0], 1026, 400, 22, there, dark)
    L.picture("home", ...HOUSE, { alpha: there, dim: dark ? 0.82 : 1 })
    L.pool(3194, 684, 150, 120, (0.34 + 0.06 * Math.sin(now * 2)) * warm, [1, 0.8, 0.42])
  }
  function doorstep(t: number) {
    const s = t - Y
    if (s < 2.18) return
    const fly = soft(s, 2.3, 3.12),
      land = s - 3.12,
      x = mix(2965, STEP[0], fly),
      k = pop((s - 2.18) * 1.1),
      y = mix(690, STEP[1], fly) - 120 * Math.sin(Math.PI * fly) * (1 - 0.35 * fly),
      wob = land > 0 ? 0.16 * Math.exp(-7 * land) * Math.cos(20 * land) : 0,
      size = 184 * k
    if (land > -0.2)
      L.pool(STEP[0], STEP[1] + 1, 76, 9, 0.4 * soft(land, -0.2, 0.05), [0.35, 0.2, 0.12])
    L.picture("parcel", x, y - 57.6 * k + 57 * wob, size * (1 + wob), size * (1 - wob), {
      lean: 0.32 * Math.sin(Math.PI * fly) * (1 - fly),
    })
    L.motes(burst(2965, 640, own, s - 2.18, 16, 80))
    kinds.forEach((kind, i) =>
      L.motes(burst(STEP[0], STEP[1] - 30, kind, land - i * 0.04, 14, 150)),
    )
    // Someone else's look: a clear line goes round the parcel.
    const look = s - 5.25
    if (look > 0)
      L.ring(
        STEP[0] - 80,
        STEP[1] - 134,
        160,
        144,
        34,
        soft(look, 0, 0.8),
        swell(look, 0, 0.2, 1.5, 2),
        HUE.clear,
      )
    for (const d of [0.8, 1.05]) {
      const w = look - d
      if (w > 0 && w < 1)
        L.ripple(
          STEP[0],
          STEP[1] - 62,
          60 + 150 * (1 - Math.exp(-3 * w)),
          0.6 * (1 - w),
          8,
          HUE.clear,
        )
    }
  }

  function homecoming(t: number, now: number) {
    const s = t - Y,
      p = (t - RETURN.t) / RETURN.T,
      { path } = RETURN,
      head = path.length * smooth(p)
    if (p < 0) return
    const home = soft(p, 0.97, 1.25),
      drop = pop((p - 0.97) * 2.2)
    L.ribbon(path, 0, head, "clear", 14, { even: home, tip: home })
    if (drop > 0) {
      L.pool(PALM[0], PALM[1] - 14, 70, 60, 0.55 * home, HUE.clear)
      L.bead(PALM[0] + 2, PALM[1] - 13 + 2 * Math.sin(now * 2), 15 * drop, [0.84, 0.87, 1])
    }
    L.motes(pieces({ ...RETURN, motes: 90 }, "clear", t, 13))
    const card = pop((s - 10.9) * 0.9)
    if (card > 0) {
      L.pool(CARD[0], CARD[1], 130, 130, 0.5 * swell(s, 10.9, 11.3, 12.4, 13.4), HUE.gold)
      L.picture(
        "recipe",
        CARD[0],
        CARD[1] + 4 * Math.sin(now * 1.6),
        CARD[2] * card,
        CARD[2] * card,
        { lean: 0.03 * Math.sin(now * 1.1) },
      )
    }
    PEBBLES.forEach(([kind, x, y], i) => {
      const u = head - 60 - i * 74,
        fly = soft(s, 11.55 + i * 0.16, 12.05 + i * 0.16),
        flash = s - 12.05 - i * 0.16
      if (u < 0) return
      const [bx, by] = path.at(Math.min(u, path.length)),
        bob = 4 * Math.sin(now * 1.6)
      if (fly < 1)
        L.bead(
          mix(bx, x, fly),
          mix(by, y + bob, fly) - 50 * Math.sin(Math.PI * fly),
          mix(14, 8, fly),
          HUE[kind],
          soft(p, 0.02, 0.06),
        )
      if (flash > 0 && flash < 0.6)
        L.ripple(
          x,
          y + bob,
          8 + 60 * (1 - Math.exp(-5 * flash)),
          0.8 * (1 - flash / 0.6),
          4,
          HUE[kind],
        )
    })
  }

  // Every step has a name on it. Names stay the same size on screen, inside the view and off the moving light.
  function names(t: number, view: SceneView) {
    const h = Math.min(30 / view.zoom, 84),
      under = 1016 + h / 2,
      last = soft(t, Y + 11.4, Y + 12.2),
      s = t - Y
    const name = (words: string, x: number, y: number, alpha: number, o: LabelOptions = {}) => {
      const inside = clamp(((view.half - Math.abs(x - view.x)) * view.zoom) / 30),
        half = (h * L.labelWidth(words, o.tick)) / 2 + 12 / view.zoom
      L.label(words, clamp(x, view.x - view.half + half, view.x + view.half - half), y, h, {
        alpha: alpha * inside,
        ...o,
      })
    }
    if (called) name(called, HOME[0], under, swell(t, 1.2, 1.6, 8.9, 9.6))
    name(called ? `${called}, your Pact` : "Your Pact", HOME[0], under, last)
    name("Your AI", ORBS[0][0] + 17, under, Math.max(swell(t, 7.5, 7.9, 9, 9.6), last))
    name("Ben’s Pact", BEN[0], under, Math.max(swell(t, 20.7, 21.1, 22.8, 23.3), last))
    name("Ana’s Pact", ANA[0], under, Math.max(swell(t, 21, 21.4, 22.8, 23.3), last))
    name("You said yes", GATE[0], GATE[1] - GATE[3] - 14 - h / 2, last)
    const check = soft(s, 6.2, 6.6),
      o = { tick: true, s: 0.6 + 0.4 * pop((s - 6.2) * 1.4) }
    name("Checked by Ana’s Pact", 3404, 738 - h / 2, check * (1 - soft(s, 8.2, 8.8)), o)
    name("Checked by Ana’s Pact", STEP[0] + 40, 446 - h / 2, last, { tick: true })
  }

  return {
    draw(t: number, now: number, view: SceneView, dark: boolean) {
      const there = start ? soft(t, 0.15, 1.05) : 1,
        lamp = parcel(t, now),
        x = lamp?.x ?? ride(t)[0],
        y = lamp?.y ?? GATE[1]
      // From back to front.
      gone.forEach(go => t < 2.5 && go(L, t))
      world(t, now, there, dark)
      braid(t, x, 1)
      if (lamp && lamp.x > GATE[0] - 90) lamp.draw([GATE[0], 1])
      doorstep(t)
      visitor(L, t, { blink: blink(now, 5), seed: 5, lean: -0.05 })
      gate(t, now, x, y, there)
      braid(t, x, -1)
      friends.forEach(([kind, at, go], i) => {
        const here = soft(t, 20.4 + i * 0.3, 20.9 + i * 0.3)
        L.pool(at[0], 1002, 200, 24, 0.32 * here, HUE[kind])
        cast(at[0], 1000, 140, 11, here, dark)
        go(L, t, { blink: blink(now, 4 + i), seed: 4 + i })
      })
      person(t, dark, there)
      avatar(t, now, dark)
      wish(t)
      machines(t, now, there)
      mac(t, now, there, dark)
      nudge(t, view)
      typing(t, view)
      if (lamp) lamp.draw([GATE[0], -1])
      yes(t, view)
      homecoming(t, now)
      names(t, view)
    },
  }
}
const mix3 = (a: number[], b: number[], k: number) => a.map((v, i) => mix(v, b[i]!, k))

// The avatars waiting to be picked. Each one with a place flows in, then stands in it.
export function createCast(L: Light) {
  const FROM: Record<Avatar, Point> = { water: [-900, -260], fire: [0, 700], grass: [900, -260] },
    made: Partial<Record<Avatar, { key: string; go: Traveller }>> = {}
  return {
    draw(
      slots: Partial<Places>,
      s: number,
      now: number,
      dark: boolean,
      look: Record<Avatar, number>,
    ) {
      for (const [i, kind] of (["water", "fire", "grass"] as Avatar[]).entries()) {
        const place = slots[kind]
        if (!place) continue
        const { size } = place,
          [x, y] = place,
          key = [x, y, size].map(Math.round).join(),
          a = chest(kind, [x, y], size),
          up = look[kind]
        if (made[kind]?.key !== key)
          made[kind] = {
            key,
            go: traveller(kind, [
              {
                t: 0.1 + i * 0.13,
                T: 0.8,
                path: curve(
                  [a[0] + FROM[kind][0], a[1] + FROM[kind][1]],
                  [a[0] + FROM[kind][0] * 0.45, a[1] + FROM[kind][1] * 0.9 + 60],
                  a,
                ),
                size,
                born: true,
                wide: size * 0.045,
                motes: 60,
              },
            ]),
          }
        const near = soft(s, 0.6 + i * 0.13, 1.1 + i * 0.13)
        L.pool(x, y + 2, size * 0.46, size * 0.05, (0.3 + 0.25 * up) * near, HUE[kind])
        L.pool(
          x,
          y,
          size * 0.32,
          size * 0.022,
          (dark ? 0.5 : 0.18) * near,
          dark ? [0, 0, 0] : [0.45, 0.27, 0.22],
        )
        if (s < 1.9 + i * 0.13) made[kind]!.go(L, s, { blink: blink(now, i * 2.3), seed: i * 1.3 })
        else
          L.avatar(
            kind,
            x,
            y - size * 0.035 * up * Math.abs(Math.sin(now * 5)),
            size * (1 + 0.05 * up),
            {
              blink: blink(now, i * 2.3),
              seed: i * 1.3,
              sx: 1 + 0.015 * up * Math.sin(now * 10),
              sy: 1 - 0.015 * up * Math.sin(now * 10),
            },
          )
      }
    },
  }
}

// The avatar in the page's own round window, which is 200 units across with its middle at 0, 0. "calm" takes turns: it works, rests, dozes off and wakes up. "surprised" lasts for as long as it is startled.
// "s" is how long it has felt that way, and "since" how long ago it was last startled.
const ROUND_TRIP = 21,
  STILL_AT: Point = [3, 2.4]
// How big each one is in there, how far down it stands, and the clear space beside its head where sleepy letters rise.
const NEST: Record<Avatar, [number, number, Point, Point]> = {
  fire: [204, 91, [60, -26], [64, -68]],
  water: [194, 62, [-6, -38], [14, -76]],
  grass: [196, 90, [50, -18], [66, -62]],
}
export function createFace(L: Light, kind: Avatar) {
  const [size, floor, low, high] = NEST[kind],
    hue = HUE[kind],
    fire = kind === "fire"
  return {
    draw(mood: string, s: number, now: number, still: boolean, since = 1e9, dark = false) {
      if (still) [s, now, since] = [STILL_AT[0], STILL_AT[1], 1e9]
      const startled = mood === "surprised",
        at = s % ROUND_TRIP,
        asleep = startled ? 0 : swell(at, 12, 12.9, 17.4, 17.7),
        work = startled ? 0 : 1 - soft(at, 7.3, 7.6) + soft(at, 20.7, 21)
      const up = startled && !still ? Math.sin(Math.PI * clamp(s / 0.42)) * 20 : 0,
        land = startled ? s - 0.42 : at - 17.6,
        wob =
          !still && land > 0 && land < 0.8 ? 0.09 * Math.exp(-7 * land) * Math.sin(20 * land) : 0,
        crouch = startled && !still ? 0.06 * swell(s, 0.05, 0.2, 0.2, 0.42) : 0
      const breath = 0.02 * asleep * Math.sin(now * 1.7),
        wow = startled ? (still ? 1 : Math.min(pop(s * 1.4), 1.1)) : 1 - soft(since, 0.05, 0.35)
      L.pool(0, floor + 1, size * 0.3, 8, 0.34 * (1 - up / 40), hue)
      L.avatar(kind, 0, floor - up, size, {
        seed: 7,
        wow,
        blink: startled ? 0 : Math.max(still ? 0 : blink(now, 6), asleep),
        sway: 1 - 0.6 * asleep,
        lean: 0.06 * asleep,
        sx: 1 + wob - crouch - breath,
        sy: 1 - wob + crouch + breath,
        ...(work > (fire ? 0.5 : 0.02) && { pose: "working", ball: fire ? 0.9 : 0.9 * work }),
      })
      // Small sleepy letters drift up beside its head.
      if (asleep > 0.5)
        for (const from of [0, 0.5]) {
          const z = (now * 0.42 + from) % 1
          L.label(
            "z",
            mix(low[0], high[0], z) + 3 * Math.sin(now * 2 + from * 6),
            mix(low[1], high[1], z),
            44 + 40 * z,
            {
              bare: dark ? mix3(hue, WHITE, 0.62) : hue.map(v => v * 0.62),
              alpha: Math.sin(Math.PI * z) * smooth((asleep - 0.5) * 2),
            },
          )
        }
    },
  }
}
