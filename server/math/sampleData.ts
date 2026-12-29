import type { ChannelKey, MarketingRow } from '../types.ts';
import { applyAdstockSeries, hillSaturation } from './linalg.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randNormal(rng: () => number): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

interface RegionSpec {
  name: string;
  baseIntercept: number;
  spendScale: number;
  channelEffects: Record<ChannelKey, number>;
}

const REGION_SPECS: RegionSpec[] = [
  {
    name: 'North',
    baseIntercept: 58000,
    spendScale: 1.08,
    channelEffects: { TV_Spend: 56000, Social_Media: 33000, Google_Ads: 49000, Newspaper: 11500 },
  },
  {
    name: 'South',
    baseIntercept: 44000,
    spendScale: 0.92,
    channelEffects: { TV_Spend: 39000, Social_Media: 48000, Google_Ads: 37000, Newspaper: 9500 },
  },
  {
    name: 'East',
    baseIntercept: 51000,
    spendScale: 1.02,
    channelEffects: { TV_Spend: 46000, Social_Media: 38000, Google_Ads: 57000, Newspaper: 14500 },
  },
  {
    name: 'West',
    baseIntercept: 63000,
    spendScale: 1.15,
    channelEffects: { TV_Spend: 52000, Social_Media: 54000, Google_Ads: 45000, Newspaper: 7500 },
  },
];

export const SYNTHETIC_ADSTOCK: Record<ChannelKey, number> = {
  TV_Spend: 0.52,
  Social_Media: 0.25,
  Google_Ads: 0.18,
  Newspaper: 0.30,
};

export const SYNTHETIC_HALF_SAT: Record<ChannelKey, number> = {
  TV_Spend: 52000,
  Social_Media: 24000,
  Google_Ads: 30000,
  Newspaper: 12000,
};

export const SYNTHETIC_SHAPE: Record<ChannelKey, number> = {
  TV_Spend: 1.3,
  Social_Media: 1.15,
  Google_Ads: 1.25,
  Newspaper: 1.1,
};

/**
 * Generates realistic weekly MMM observations across North, South, East, and West
 * with seasonality, adstock carryover, Hill diminishing returns, regional heterogeneity, and noise.
 */
export function generateSyntheticDataset(options?: {
  weeks?: number;
  seed?: number;
  includeQualityIssues?: boolean;
}): MarketingRow[] {
  const weeks = Math.max(52, Math.min(208, options?.weeks ?? 104));
  const seed = options?.seed ?? 202604;
  const includeIssues = options?.includeQualityIssues ?? false;
  const rng = mulberry32(seed);

  const startDate = new Date('2024-01-01T00:00:00Z');
  const rows: MarketingRow[] = [];
  let rowIndex = 1;

  for (const spec of REGION_SPECS) {
    const tvRaw: number[] = [];
    const socialRaw: number[] = [];
    const googleRaw: number[] = [];
    const newsRaw: number[] = [];
    const dates: string[] = [];

    for (let w = 0; w < weeks; w++) {
      const d = new Date(startDate.getTime() + w * 7 * 86400000);
      dates.push(d.toISOString().slice(0, 10));

      const annualWave = Math.sin((2 * Math.PI * (w - 4)) / 52);
      const q4Boost = w % 52 >= 42 ? 1.22 : 1.0;

      // Realistic channel spend cycles with independent campaign variation
      const tv = Math.max(
        6000,
        (24000 + 8000 * annualWave + randNormal(rng) * 4800 + (w % 13 === 2 ? 9000 : 0)) *
          spec.spendScale *
          q4Boost
      );
      const social = Math.max(
        3500,
        (14500 + 3500 * Math.cos((2 * Math.PI * w) / 26) + randNormal(rng) * 3200) *
          spec.spendScale *
          (w % 52 >= 40 ? 1.15 : 1.0)
      );
      const google = Math.max(
        4000,
        (19000 + 4200 * annualWave + randNormal(rng) * 3800 + (w % 8 === 0 ? 5500 : 0)) *
          spec.spendScale
      );
      const news = Math.max(
        1000,
        (6800 - 1500 * (w / weeks) + randNormal(rng) * 1800) * spec.spendScale
      );

      tvRaw.push(Math.round(tv * 100) / 100);
      socialRaw.push(Math.round(social * 100) / 100);
      googleRaw.push(Math.round(google * 100) / 100);
      newsRaw.push(Math.round(news * 100) / 100);
    }

    const tvAd = applyAdstockSeries(tvRaw, SYNTHETIC_ADSTOCK.TV_Spend);
    const socialAd = applyAdstockSeries(socialRaw, SYNTHETIC_ADSTOCK.Social_Media);
    const googleAd = applyAdstockSeries(googleRaw, SYNTHETIC_ADSTOCK.Google_Ads);
    const newsAd = applyAdstockSeries(newsRaw, SYNTHETIC_ADSTOCK.Newspaper);

    for (let w = 0; w < weeks; w++) {
      const seasonSales = 7800 * Math.sin((2 * Math.PI * (w - 6)) / 52) + 95 * w;
      const tvLift =
        spec.channelEffects.TV_Spend *
        hillSaturation(tvAd[w], SYNTHETIC_HALF_SAT.TV_Spend, SYNTHETIC_SHAPE.TV_Spend);
      const socialLift =
        spec.channelEffects.Social_Media *
        hillSaturation(socialAd[w], SYNTHETIC_HALF_SAT.Social_Media, SYNTHETIC_SHAPE.Social_Media);
      const googleLift =
        spec.channelEffects.Google_Ads *
        hillSaturation(googleAd[w], SYNTHETIC_HALF_SAT.Google_Ads, SYNTHETIC_SHAPE.Google_Ads);
      const newsLift =
        spec.channelEffects.Newspaper *
        hillSaturation(newsAd[w], SYNTHETIC_HALF_SAT.Newspaper, SYNTHETIC_SHAPE.Newspaper);

      const noise = randNormal(rng) * 3200;
      const sales = Math.max(15000, spec.baseIntercept + seasonSales + tvLift + socialLift + googleLift + newsLift + noise);

      rows.push({
        rowIndex: rowIndex++,
        Date: dates[w],
        Region: spec.name,
        TV_Spend: tvRaw[w],
        Social_Media: socialRaw[w],
        Google_Ads: googleRaw[w],
        Newspaper: newsRaw[w],
        Sales: Math.round(sales * 100) / 100,
      });
    }
  }

  // Optionally inject realistic data quality issues for preprocessing demonstration
  if (includeIssues && rows.length > 40) {
    rows[12].TV_Spend = null;
    rows[45].Social_Media = null;
    rows[120].Google_Ads = null;
    rows[210].Newspaper = null;
    rows[275].Sales = null;
    rows[33].TV_Spend = Math.round((rows[33].TV_Spend ?? 20000) * 3.4);
    rows[188].Social_Media = Math.round((rows[188].Social_Media ?? 12000) * 3.2);
    // Duplicate two rows
    rows.push({ ...rows[18], rowIndex: rowIndex++ });
    rows.push({ ...rows[95], rowIndex: rowIndex++ });
  }

  // Sort chronologically by Date then Region
  rows.sort((a, b) => (a.Date === b.Date ? a.Region.localeCompare(b.Region) : a.Date.localeCompare(b.Date)));
  return rows.map((r, i) => ({ ...r, rowIndex: i + 1 }));
}
