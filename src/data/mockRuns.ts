import type {
  LatLngPoint,
  RunActivity,
  RunSplit,
  RunTelemetrySeries,
  RunsDataset,
  SplitIntensity,
} from '../types/run';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface RealCorridor {
  id: string;
  titleZh: string;
  subtitleEn: string;
  location: string;
  kind: 'tempo' | 'long' | 'easy' | 'interval' | 'trail';
  baseElevPerKm: number;
  waypoints: LatLngPoint[];
  storyNotes: string[];
}

/**
 * Real-world Shanghai street & riverside running corridors (WGS-84 [lat, lng]).
 * Each polyline follows actual parks, bridges, avenues, and Huangpu River promenades
 * so zooming in on the Leaflet map shows authentic street alignment.
 */
const REAL_CORRIDORS: RealCorridor[] = [
  {
    id: 'west-bund',
    titleZh: '徐汇滨江节奏跑',
    subtitleEn: 'WEST BUND TEMPO',
    location: '徐汇滨江 · West Bund',
    kind: 'tempo',
    baseElevPerKm: 4.2,
    waypoints: [
      [31.1968, 121.4666],
      [31.1932, 121.4638],
      [31.1895, 121.4614],
      [31.1852, 121.4596],
      [31.1806, 121.4582],
      [31.1755, 121.4578],
      [31.1704, 121.4584],
      [31.1651, 121.4598],
      [31.1604, 121.4615],
      [31.1586, 121.4602],
      [31.1642, 121.4579],
      [31.1708, 121.4566],
      [31.1781, 121.4565],
      [31.1856, 121.4579],
      [31.1918, 121.4615],
      [31.1968, 121.4666],
    ],
    storyNotes: [
      '晨雾散开前在龙腾大道江边巡航，最后 3 公里自然提速到 4\'20"。',
      '江风微凉，心率稳在有氧阈值下沿，步频全程咬住 180 spm。',
      '美术馆外墙亮起晨光，跑过滑板公园时整条滨江几乎只有脚步声。',
    ],
  },
  {
    id: 'century-park',
    titleZh: '世纪公园外环拉练',
    subtitleEn: 'CENTURY PARK 5K LOOP',
    location: '浦东世纪公园 · Century Park',
    kind: 'easy',
    baseElevPerKm: 3.1,
    waypoints: [
      [31.2216, 121.5515],
      [31.2225, 121.5568],
      [31.2212, 121.5618],
      [31.2169, 121.5624],
      [31.2121, 121.5608],
      [31.2094, 121.5562],
      [31.2098, 121.5504],
      [31.2128, 121.5468],
      [31.2175, 121.5476],
      [31.2216, 121.5515],
    ],
    storyNotes: [
      '两圈标准外环轻松跑，梧桐树影把沥青跑道切成明暗相间的节拍。',
      '工作后的恢复排酸跑，刻意压低配速让心率停在二区。',
      '经典 5 公里闭环，遇上好多熟悉的晨跑面孔互相点头致意。',
    ],
  },
  {
    id: 'east-bank-long',
    titleZh: '浦东东岸滨江长距离',
    subtitleEn: 'EAST BANK LONG RUN',
    location: '浦东滨江东岸 · East Bank',
    kind: 'long',
    baseElevPerKm: 6.4,
    waypoints: [
      [31.2424, 121.5009],
      [31.2392, 121.4978],
      [31.2345, 121.4971],
      [31.2292, 121.4998],
      [31.2236, 121.5042],
      [31.2178, 121.5064],
      [31.2116, 121.5051],
      [31.2048, 121.5015],
      [31.1982, 121.4962],
      [31.1924, 121.4886],
      [31.1862, 121.4808],
      [31.1794, 121.4748],
      [31.1715, 121.4718],
      [31.1636, 121.4734],
      [31.1562, 121.4766],
      [31.1638, 121.4754],
      [31.1726, 121.4742],
      [31.1818, 121.4782],
      [31.1912, 121.4892],
      [31.2016, 121.4998],
      [31.2128, 121.5068],
      [31.2255, 121.5038],
      [31.2368, 121.4986],
      [31.2424, 121.5009],
    ],
    storyNotes: [
      '从陆家嘴一路贯通到前滩，穿过世博公园和三座轮渡码头，全程负分段收尾。',
      '周日长距离拉练，45 分钟与 90 分钟准时补给，后程腿感依然轻盈。',
      '沿着红色塑胶跑步道看着天际线从灰蓝变金黄，长距离最迷人的时刻。',
    ],
  },
  {
    id: 'bund-suzhou-creek',
    titleZh: '外滩与苏州河晨曦环线',
    subtitleEn: 'BUND & SUZHOU CREEK',
    location: '外滩 · 苏州河',
    kind: 'tempo',
    baseElevPerKm: 5.2,
    waypoints: [
      [31.2442, 121.4908],
      [31.2439, 121.4848],
      [31.2426, 121.4785],
      [31.2408, 121.4722],
      [31.2389, 121.4664],
      [31.2368, 121.4608],
      [31.2336, 121.4562],
      [31.2314, 121.4624],
      [31.2338, 121.4708],
      [31.2364, 121.4796],
      [31.2374, 121.4896],
      [31.2412, 121.4909],
      [31.2442, 121.4908],
    ],
    storyNotes: [
      '清晨 6 点前穿过外白渡桥，红砖老仓库在苏州河水面拉出长长的倒影。',
      '避开人潮的外滩亲水平台，迎着朝阳完成 10 公里有氧巡航。',
    ],
  },
  {
    id: 'wukang-concession',
    titleZh: '梧桐街区清晨漫跑',
    subtitleEn: 'WUKANG & FUXING STREETS',
    location: '徐汇衡复 · 武康路',
    kind: 'easy',
    baseElevPerKm: 2.8,
    waypoints: [
      [31.2066, 121.4368],
      [31.2116, 121.4388],
      [31.2148, 121.4426],
      [31.2136, 121.4494],
      [31.2088, 121.4518],
      [31.2044, 121.4488],
      [31.2028, 121.4428],
      [31.2066, 121.4368],
    ],
    storyNotes: [
      '趁咖啡店还没拉起卷帘门，在武康路、复兴西路和湖南路之间画出一个小方格。',
      '落叶铺满人行道，每一步都能听见清脆的沙沙声。',
    ],
  },
  {
    id: 'lupu-intervals',
    titleZh: '卢浦世博滨江间歇 6×1K',
    subtitleEn: 'EXPO BRIDGE INTERVALS',
    location: '南外滩 · 世博滨江',
    kind: 'interval',
    baseElevPerKm: 8.8,
    waypoints: [
      [31.2008, 121.4718],
      [31.1986, 121.4782],
      [31.1966, 121.4848],
      [31.1992, 121.4918],
      [31.2048, 121.4962],
      [31.2112, 121.4978],
      [31.2118, 121.4958],
      [31.2054, 121.4944],
      [31.1998, 121.4902],
      [31.1976, 121.4836],
      [31.1996, 121.4771],
      [31.2008, 121.4718],
    ],
    storyNotes: [
      '六组 1000 米间歇配 90 秒慢跑恢复，组间配速全卡在 4\'05"-4\'12"。',
      '卢浦大桥拱影下冲刺，最后一组顶住逆风依然没有掉速。',
    ],
  },
  {
    id: 'qiantan-park',
    titleZh: '前滩休闲公园落日跑',
    subtitleEn: 'QIANTAN SUNSET LOOP',
    location: '前滩滨江 · Qiantan',
    kind: 'easy',
    baseElevPerKm: 4.5,
    waypoints: [
      [31.1588, 121.4756],
      [31.1544, 121.4748],
      [31.1492, 121.4742],
      [31.1456, 121.4768],
      [31.1474, 121.4816],
      [31.1526, 121.4822],
      [31.1574, 121.4804],
      [31.1588, 121.4756],
    ],
    storyNotes: [
      '粉紫色晚霞铺满前滩草坪，耳机里刚好切到喜欢的节奏。',
      '很舒服的一趟傍晚放松跑，跑完顺路拉伸吹了十分钟江风。',
    ],
  },
  {
    id: 'north-bund-half',
    titleZh: '北外滩 — 杨浦滨江半马',
    subtitleEn: 'NORTH BUND HALF MARATHON',
    location: '北外滩 · 杨浦滨江',
    kind: 'long',
    baseElevPerKm: 7.2,
    waypoints: [
      [31.2458, 121.4946],
      [31.2484, 121.5032],
      [31.2512, 121.5126],
      [31.2536, 121.5228],
      [31.2562, 121.5338],
      [31.2602, 121.5442],
      [31.2654, 121.5528],
      [31.2672, 121.5506],
      [31.2618, 121.5418],
      [31.2574, 121.5316],
      [31.2546, 121.5204],
      [31.2518, 121.5102],
      [31.2492, 121.5014],
      [31.2458, 121.4946],
    ],
    storyNotes: [
      '一路穿过百年工业遗址栈道，21.1 公里稳稳跑进 1 小时 38 分，刷新年度训练半马最好成绩。',
      '杨浦大桥底下的风声很有力量感，全程专注呼吸与摆臂节奏。',
    ],
  },
];

/**
 * Interpolates a corridor with subtle organic GPS jitter so overlapping runs
 * along the same street create a rich luminous Strava-like route braid.
 */
function sampleCorridor(
  waypoints: LatLngPoint[],
  rand: () => number,
  spread = 0.00055
): LatLngPoint[] {
  const result: LatLngPoint[] = [];
  const shiftLat = (rand() - 0.5) * spread * 1.4;
  const shiftLng = (rand() - 0.5) * spread * 1.4;

  for (let i = 0; i < waypoints.length - 1; i++) {
    const [lat1, lng1] = waypoints[i];
    const [lat2, lng2] = waypoints[i + 1];
    const steps = 3;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const jitterLat = (rand() - 0.5) * spread * 0.55;
      const jitterLng = (rand() - 0.5) * spread * 0.55;
      result.push([
        Number((lat1 + (lat2 - lat1) * t + shiftLat + jitterLat).toFixed(6)),
        Number((lng1 + (lng2 - lng1) * t + shiftLng + jitterLng).toFixed(6)),
      ]);
    }
  }
  const last = waypoints[waypoints.length - 1];
  result.push([
    Number((last[0] + shiftLat).toFixed(6)),
    Number((last[1] + shiftLng).toFixed(6)),
  ]);
  return result;
}

function buildElevationProfile(
  distanceKm: number,
  elevationGainM: number,
  rand: () => number
): number[] {
  const count = Math.max(16, Math.min(44, Math.round(distanceKm * 2)));
  const amp = Math.max(2.5, elevationGainM / Math.max(distanceKm, 4));
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const p = i / (count - 1);
    const val =
      8 +
      Math.sin(p * Math.PI * 2.5) * amp * 0.8 +
      Math.cos(p * Math.PI * 6) * amp * 0.35 +
      (rand() - 0.5) * amp * 0.3;
    out.push(Number(Math.max(2, val).toFixed(1)));
  }
  return out;
}

function buildPaceSplits(
  distanceKm: number,
  avgPaceSec: number,
  kind: RealCorridor['kind'],
  rand: () => number
): number[] {
  const fullKm = Math.max(1, Math.min(50, Math.floor(distanceKm + 1e-9)));
  const remKm = Math.round((distanceKm - fullKm) * 100) / 100;
  const count = remKm >= 0.05 ? fullKm + 1 : fullKm;
  const splits: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / Math.max(1, count - 1);
    let delta = (rand() - 0.5) * 10;
    if (kind === 'tempo') delta += (0.5 - t) * 14;
    else if (kind === 'interval') delta += i % 2 === 0 ? -16 : 12;
    else if (kind === 'long') delta += t > 0.72 ? -8 : 3;
    splits.push(Math.round(avgPaceSec + delta));
  }
  return splits;
}

function buildDetailedSplits(
  distanceKm: number,
  paceSplits: number[],
  avgPaceSec: number,
  avgHr: number,
  maxHr: number,
  avgCadence: number,
  elevationGainM: number,
  rand: () => number
): RunSplit[] {
  const count = paceSplits.length;
  if (count === 0) return [];

  const fullKm = Math.max(1, Math.floor(distanceKm + 1e-9));
  const remKm = Math.round((distanceKm - fullKm) * 100) / 100;
  const hasPartial = remKm >= 0.05 && count === fullKm + 1;

  const rawElev = paceSplits.map((_, idx) =>
    (0.35 + rand() * 1.3) * (hasPartial && idx === count - 1 ? remKm : 1)
  );
  const rawSum = rawElev.reduce((sum, v) => sum + v, 0) || 1;
  const elevs =
    elevationGainM > 0
      ? rawElev.map((v) => Math.max(0, Math.round((v / rawSum) * elevationGainM)))
      : rawElev.map(() => 0);

  if (elevationGainM > 0) {
    const diff = elevationGainM - elevs.reduce((sum, v) => sum + v, 0);
    if (diff !== 0) {
      let bestIdx = 0;
      for (let i = 1; i < rawElev.length; i++) {
        if (rawElev[i] > rawElev[bestIdx]) bestIdx = i;
      }
      elevs[bestIdx] = Math.max(0, elevs[bestIdx] + diff);
    }
  }

  return paceSplits.map((paceSec, idx) => {
    const isPartialLast = hasPartial && idx === count - 1;
    const splitDistKm = isPartialLast ? remKm : 1;
    const durationSec = Math.max(1, Math.round(paceSec * splitDistKm));
    const exactPaceSec = splitDistKm === 1 ? durationSec : Math.round(durationSec / splitDistKm);
    const progress = count > 1 ? idx / (count - 1) : 0.5;
    const warmupAndDrift = idx === 0 ? -5 : Math.round((progress - 0.35) * 8);
    const paceEffort = Math.round((avgPaceSec - exactPaceSec) * 0.35);
    const jitter = Math.round((rand() - 0.5) * 4);
    const hr = Math.max(116, Math.min(maxHr, avgHr + warmupAndDrift + paceEffort + jitter));
    const cadence = Math.max(160, Math.round(avgCadence + paceEffort * 0.25 + (rand() - 0.5) * 3));
    return {
      km: idx + 1,
      distanceKm: splitDistKm,
      durationSec,
      paceSec: exactPaceSec,
      hr,
      cadence,
      elevM: elevs[idx],
    };
  });
}

function buildMockIntervalLaps(
  distanceKm: number,
  avgPaceSec: number,
  avgHr: number,
  maxHr: number,
  avgCadence: number,
  elevationGainM: number,
  rand: () => number
): RunSplit[] {
  const laps: RunSplit[] = [];
  let remaining = distanceKm;

  const pushDurationLap = (
    durationSec: number,
    paceDelta: number,
    hrDelta: number,
    cadDelta: number,
    intensity: SplitIntensity
  ) => {
    const rawPace = Math.max(200, Math.round(avgPaceSec + paceDelta + (rand() - 0.5) * 6));
    const dist = Math.round((durationSec / rawPace) * 100) / 100;
    if (dist < 0.05 || remaining < dist + 0.3) return false;
    const paceSec = Math.round(durationSec / (durationSec / rawPace));
    laps.push({
      km: laps.length + 1,
      distanceKm: dist,
      durationSec,
      paceSec,
      hr: Math.max(118, Math.min(maxHr, Math.round(avgHr + hrDelta + (rand() - 0.5) * 4))),
      cadence: Math.max(156, Math.round(avgCadence + cadDelta)),
      elevM: 0,
      intensity,
    });
    remaining = Math.round((remaining - dist) * 100) / 100;
    return true;
  };

  const pushDistanceLap = (
    dist: number,
    paceDelta: number,
    hrDelta: number,
    cadDelta: number,
    intensity: SplitIntensity
  ) => {
    const d = Math.round(dist * 100) / 100;
    if (d < 0.05) return;
    const rawPace = Math.max(200, Math.round(avgPaceSec + paceDelta + (rand() - 0.5) * 6));
    const durationSec = Math.max(1, Math.round(rawPace * d));
    const paceSec = Math.round(durationSec / d);
    laps.push({
      km: laps.length + 1,
      distanceKm: d,
      durationSec,
      paceSec,
      hr: Math.max(118, Math.min(maxHr, Math.round(avgHr + hrDelta + (rand() - 0.5) * 4))),
      cadence: Math.max(158, Math.round(avgCadence + cadDelta)),
      elevM: 0,
      intensity,
    });
    remaining = Math.round((remaining - d) * 100) / 100;
  };

  pushDistanceLap(Math.min(1.6, Math.max(1.0, remaining * 0.16)), 38, -18, -8, 'warmup');
  let rep = 0;
  while (remaining > 1.3 && rep < 10) {
    if (!pushDurationLap(180, -26, 12, 8, 'active')) break;
    if (remaining > 0.7) {
      pushDurationLap(60, 72, -10, -14, 'rest');
    }
    rep += 1;
  }
  if (remaining >= 0.05) {
    pushDistanceLap(remaining, 42, -14, -8, 'cooldown');
  }

  if (elevationGainM > 0 && laps.length > 0) {
    const totalDist = laps.reduce((sum, l) => sum + (l.distanceKm ?? 0), 0) || 1;
    let assigned = 0;
    for (let i = 0; i < laps.length; i++) {
      const share = Math.round(((laps[i].distanceKm ?? 0) / totalDist) * elevationGainM);
      laps[i].elevM = share;
      assigned += share;
    }
    laps[0].elevM = Math.max(0, laps[0].elevM + (elevationGainM - assigned));
  }
  return laps;
}

function buildMockTelemetrySeries(
  distanceKm: number,
  splits: RunSplit[],
  avgPaceSec: number,
  avgHr: number,
  maxHr: number,
  avgCadence: number,
  rand: () => number
): RunTelemetrySeries {
  const count = 80;
  const d: number[] = [];
  const t: number[] = [];
  const p: number[] = [];
  const h: number[] = [];
  const c: number[] = [];

  const segments: {
    startD: number;
    endD: number;
    startT: number;
    durT: number;
    paceSec: number;
    hr: number;
    cad: number;
    intensity?: SplitIntensity;
  }[] = [];

  let cumD = 0;
  let cumT = 0;
  for (let i = 0; i < splits.length; i++) {
    const sp = splits[i];
    const segDist = Math.max(0, sp.distanceKm ?? 1);
    const segDur =
      sp.durationSec && sp.durationSec > 0
        ? sp.durationSec
        : Math.max(1, Math.round((sp.paceSec || avgPaceSec) * Math.max(0.05, segDist)));
    if (segDist <= 0) {
      cumT += segDur;
      continue;
    }
    segments.push({
      startD: cumD,
      endD: cumD + segDist,
      startT: cumT,
      durT: segDur,
      paceSec: sp.paceSec > 0 ? sp.paceSec : avgPaceSec,
      hr: sp.hr > 0 ? sp.hr : avgHr,
      cad: sp.cadence && sp.cadence > 0 ? sp.cadence : avgCadence,
      intensity: sp.intensity,
    });
    cumD += segDist;
    cumT += segDur;
  }

  const totalSpanD = cumD > 0 ? cumD : distanceKm;
  let segIdx = 0;

  for (let i = 0; i < count; i++) {
    const ratio = i / (count - 1);
    const targetDistKm = distanceKm * ratio;
    const lookupD = Math.min(totalSpanD, ratio * totalSpanD);

    while (segIdx < segments.length - 1 && lookupD > segments[segIdx].endD + 1e-6) {
      segIdx += 1;
    }
    const seg = segments[segIdx];
    const prevSeg = segIdx > 0 ? segments[segIdx - 1] : seg;
    const segSpan = seg ? Math.max(1e-6, seg.endD - seg.startD) : 1;
    const localFrac = seg ? Math.min(1, Math.max(0, (lookupD - seg.startD) / segSpan)) : ratio;

    const elapsedSec = seg
      ? Math.round(seg.startT + localFrac * seg.durT)
      : Math.round(distanceKm * avgPaceSec * ratio);

    const isStep =
      seg?.intensity === 'active' || seg?.intensity === 'rest' || seg?.intensity === 'recovery';
    const basePace = seg
      ? isStep
        ? seg.paceSec
        : prevSeg.paceSec + (seg.paceSec - prevSeg.paceSec) * Math.min(1, localFrac * 1.4)
      : avgPaceSec;
    const wave = isStep ? (rand() - 0.5) * 5 : Math.sin(i * 0.42) * 3 + (rand() - 0.5) * 4;
    const paceVal = Math.min(960, Math.max(135, Math.round(basePace + wave)));

    let hrTarget = seg ? seg.hr : avgHr;
    if (i < 6) {
      const ramp = i / 6;
      hrTarget = Math.max(106, hrTarget - Math.round((1 - ramp) * 18));
    } else if (seg?.intensity === 'active') {
      hrTarget = seg.hr + Math.round((localFrac - 0.45) * 9);
    } else if (seg?.intensity === 'rest' || seg?.intensity === 'recovery') {
      const startHr = Math.max(seg.hr + 8, prevSeg.hr);
      hrTarget = Math.round(startHr - (startHr - seg.hr) * Math.min(1, localFrac * 1.15));
    }
    const hrVal = Math.min(maxHr, Math.max(100, Math.round(hrTarget + (rand() - 0.5) * 3)));

    const baseCad = seg ? seg.cad : avgCadence;
    const cadVal = Math.max(148, Math.round(baseCad + (rand() - 0.5) * 3));

    d.push(Math.round(targetDistKm * 100) / 100);
    t.push(Math.max(0, elapsedSec));
    p.push(paceVal);
    h.push(hrVal);
    c.push(cadVal);
  }

  return { d, t, p, h, c };
}

function buildHrZones(
  durationSec: number,
  avgHr: number,
  kind: RealCorridor['kind'],
  rand: () => number
): number[] {
  if (durationSec <= 0) return [0, 0, 0, 0, 0];
  let baseWeights: [number, number, number, number, number];
  if (kind === 'interval') {
    baseWeights = [0.09, 0.22, 0.21, 0.33, 0.15];
  } else if (kind === 'tempo' || avgHr >= 162) {
    baseWeights = [0.06, 0.22, 0.44, 0.25, 0.03];
  } else if (kind === 'long') {
    baseWeights = [0.12, 0.48, 0.3, 0.09, 0.01];
  } else {
    baseWeights = [0.34, 0.5, 0.13, 0.03, 0];
  }

  const jittered = baseWeights.map((w) =>
    w > 0 ? Math.max(0.01, w * (0.86 + rand() * 0.28)) : 0
  );
  const weightSum = jittered.reduce((sum, v) => sum + v, 0) || 1;
  const activeSec = Math.round(durationSec * (0.94 + rand() * 0.04));
  return jittered.map((w) => Math.max(0, Math.round((w / weightSum) * activeSec)));
}

function generateYearRuns(
  year: number,
  endMonth: number,
  endDay: number,
  seed: number,
  targetRuns: number
): RunActivity[] {
  const rand = mulberry32(seed);
  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year, endMonth - 1, endDay));

  const allDays: Date[] = [];
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    allDays.push(new Date(d));
  }

  const dayWeights = [0.88, 0.18, 0.65, 0.75, 0.44, 0.68, 0.52];
  const pinned2026 = new Set([
    '2026-12-19',
    '2026-12-17',
    '2026-12-14',
    '2026-12-11',
    '2026-12-08',
    '2026-11-29',
    '2026-10-25',
    '2026-10-18',
    '2026-06-14',
  ]);

  const scored = allDays.map((date) => {
    const dow = date.getUTCDay();
    const month = date.getUTCMonth();
    const seasonal = month >= 8 && month <= 10 ? 1.24 : month <= 1 ? 0.82 : 1.0;
    const iso = date.toISOString().slice(0, 10);
    const pin = year === 2026 && pinned2026.has(iso) ? 10 : 0;
    return { date, score: pin + dayWeights[dow] * seasonal * (0.55 + rand() * 0.9) };
  });

  scored.sort((a, b) => b.score - a.score);
  const chosen = scored
    .slice(0, Math.min(targetRuns, scored.length))
    .map((x) => x.date)
    .sort((a, b) => a.getTime() - b.getTime());

  const weathers = ['晴 · 11°C', '薄雾 · 8°C', '多云 · 16°C', '微风 · 19°C', '晴朗 · 14°C'];

  return chosen.map((date, idx) => {
    const isoDate = date.toISOString().slice(0, 10);
    const dow = date.getUTCDay();
    const month = date.getUTCMonth();

    let kind: RealCorridor['kind'];
    if (dow === 0) kind = 'long';
    else if (dow === 3) kind = rand() > 0.45 ? 'tempo' : 'interval';
    else if (dow === 5) kind = rand() > 0.45 ? 'tempo' : 'easy';
    else kind = 'easy';

    const pool = REAL_CORRIDORS.filter((c) => c.kind === kind);
    let corridor = pool[Math.floor(rand() * pool.length)] ?? REAL_CORRIDORS[0];

    let distanceKm: number;
    let paceSecPerKm: number;
    let avgHr: number;
    let startHour = rand() > 0.3 ? 6 + Math.floor(rand() * 2) : 18 + Math.floor(rand() * 2);
    let startMin = Math.floor(rand() * 60);
    let title = corridor.titleZh;
    let note = corridor.storyNotes[Math.floor(rand() * corridor.storyNotes.length)];

    if (kind === 'long') {
      const peak = month >= 8 && month <= 10 ? 3.2 : 0;
      distanceKm = 15.2 + rand() * 7.8 + peak;
      paceSecPerKm = 288 + (rand() - 0.5) * 22;
      avgHr = 153 + Math.round((rand() - 0.5) * 10);
    } else if (kind === 'tempo') {
      distanceKm = 9.5 + rand() * 4.5;
      paceSecPerKm = 274 + (rand() - 0.5) * 18;
      avgHr = 160 + Math.round((rand() - 0.5) * 10);
    } else if (kind === 'interval') {
      distanceKm = 8.4 + rand() * 3.6;
      paceSecPerKm = 264 + (rand() - 0.5) * 16;
      avgHr = 166 + Math.round((rand() - 0.5) * 8);
    } else {
      distanceKm = 6.2 + rand() * 4.4;
      paceSecPerKm = 308 + (rand() - 0.5) * 22;
      avgHr = 141 + Math.round((rand() - 0.5) * 10);
    }

    // Curated signature story moments for 2026
    if (isoDate === '2026-12-19') {
      corridor = REAL_CORRIDORS[0];
      title = '徐汇滨江节奏跑 12K';
      distanceKm = 12.4;
      paceSecPerKm = 276;
      avgHr = 157;
      startHour = 6;
      startMin = 24;
      note = '冬日清晨的徐汇滨江，江面飘着薄雾，最后三公里自然提速到 4\'18"。';
    } else if (isoDate === '2026-12-14') {
      corridor = REAL_CORRIDORS[7];
      title = '北外滩 — 杨浦滨江半马';
      distanceKm = 21.1;
      paceSecPerKm = 279;
      avgHr = 161;
      startHour = 6;
      startMin = 8;
      note = '21.1 公里训练半马跑出 1:38:07，工业遗址栈道上的晨光格外迷人。';
    } else if (isoDate === '2026-11-29') {
      corridor = REAL_CORRIDORS[0];
      title = '上海马拉松 · 全马 PB';
      distanceKm = 42.2;
      paceSecPerKm = 282;
      avgHr = 165;
      startHour = 7;
      startMin = 0;
      note = '2026 上海马拉松全程 42.195 公里净成绩 03:18:24，后程徐汇滨江顶住逆风稳稳刷新全马 PB。';
    } else if (isoDate === '2026-10-25') {
      corridor = REAL_CORRIDORS[2];
      title = '浦东东岸全线 28K 长距离';
      distanceKm = 28.4;
      paceSecPerKm = 286;
      avgHr = 155;
      startHour = 6;
      startMin = 0;
      note = '今年最长的一跑！从陆家嘴一路跑到前滩再折返，全程保持稳健配速。';
    } else if (isoDate === '2026-10-18') {
      corridor = REAL_CORRIDORS[5];
      title = '卢浦世博大桥间歇破风';
      distanceKm = 10.6;
      paceSecPerKm = 258;
      avgHr = 169;
      startHour = 6;
      startMin = 35;
      note = '秋高气爽跑出今年最快 10K 均速 4\'18"/km，体感轻盈得像踩在弹簧上。';
    } else if (isoDate === '2026-06-14') {
      corridor = REAL_CORRIDORS[3];
      title = '外滩日出破晓跑';
      distanceKm = 11.8;
      paceSecPerKm = 294;
      avgHr = 148;
      startHour = 5;
      startMin = 32;
      note = '全年最早出发的一天：05:32 跑上外白渡桥，看着东方明珠背后一点点泛红。';
    }

    distanceKm = Number(distanceKm.toFixed(1));
    paceSecPerKm = Math.round(paceSecPerKm);
    const durationSec = Math.round(distanceKm * paceSecPerKm);
    const elevationGainM = Math.max(
      14,
      Math.round(distanceKm * corridor.baseElevPerKm * (0.85 + rand() * 0.4))
    );

    const startedAt = `${isoDate}T${String(startHour).padStart(2, '0')}:${String(
      startMin
    ).padStart(2, '0')}:00+08:00`;

    const maxHr = avgHr + 15 + Math.floor(rand() * 9);
    const cadence = 175 + Math.round((rand() - 0.35) * 10);
    const gpsPoints = sampleCorridor(corridor.waypoints, rand);
    const elevationProfile = buildElevationProfile(distanceKm, elevationGainM, rand);
    const rawPaceSplits = buildPaceSplits(distanceKm, paceSecPerKm, corridor.kind, rand);
    const splits =
      corridor.kind === 'interval'
        ? buildMockIntervalLaps(
            distanceKm,
            paceSecPerKm,
            avgHr,
            maxHr,
            cadence,
            elevationGainM,
            rand
          )
        : buildDetailedSplits(
            distanceKm,
            rawPaceSplits,
            paceSecPerKm,
            avgHr,
            maxHr,
            cadence,
            elevationGainM,
            rand
          );
    const paceSplits = splits.filter((s) => s.paceSec > 0).map((s) => s.paceSec);
    const hrZones = buildHrZones(durationSec, avgHr, corridor.kind, rand);
    const series = buildMockTelemetrySeries(
      distanceKm,
      splits,
      paceSecPerKm,
      avgHr,
      maxHr,
      cadence,
      rand
    );

    return {
      id: `${year}-${String(idx + 1).padStart(3, '0')}`,
      yearIndex: idx + 1,
      date: isoDate,
      startedAt,
      title,
      subtitle: corridor.subtitleEn,
      distanceKm,
      durationSec,
      paceSecPerKm,
      avgHr,
      maxHr,
      elevationGainM,
      cadence,
      vo2Max: year === 2026 ? 55 + Math.floor((idx / Math.max(1, chosen.length)) * 3) : 54,
      calories: Math.round(distanceKm * 63),
      runType: corridor.kind,
      location: corridor.location,
      gpsPoints,
      elevationProfile,
      paceSplits,
      splits,
      hrZones,
      series,
      storyNote: note,
      weather: weathers[Math.floor(rand() * weathers.length)],
      device: 'Garmin Forerunner 965',
      source: 'mock',
    };
  });
}

export function createMockDataset(): RunsDataset {
  const runs2024 = generateYearRuns(2024, 12, 31, 202408, 114);
  const runs2025 = generateYearRuns(2025, 12, 31, 202511, 142);
  const runs2026 = generateYearRuns(2026, 12, 20, 202612, 164);

  const runs = [...runs2024, ...runs2025, ...runs2026].sort((a, b) =>
    b.date.localeCompare(a.date)
  );

  return {
    version: 2,
    athlete: 'Gavin',
    city: '上海 · Shanghai',
    updatedAt: '2026-12-21T06:00:00+08:00',
    source: 'mock',
    deviceDefault: 'Garmin Forerunner 965',
    marathonPb: {
      timeSec: 3 * 3600 + 18 * 60 + 24,
      date: '2026-11-29',
      distanceKm: 42.195,
      raceName: 'SHANGHAI MARATHON',
    },
    runs,
  };
}
