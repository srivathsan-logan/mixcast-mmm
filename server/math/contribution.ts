import {
  CHANNELS,
  CHANNEL_LABELS,
  type BaseModelResult,
  type ChannelKey,
  type ContributionResult,
  type HierarchicalModelResult,
  type MarketingRow,
} from '../types.ts';
import { buildTransformedRows } from './preprocessing.ts';

export function computeMarketingContribution(
  datasetId: number,
  rows: MarketingRow[],
  baseModel: BaseModelResult | null,
  hierModel: HierarchicalModelResult | null,
  preferredModel?: 'base' | 'hierarchical'
): ContributionResult {
  const completeRows = rows.filter(
    (r) =>
      r.Sales !== null &&
      CHANNELS.every((c) => r[c] !== null && Number.isFinite(r[c]))
  );

  let modelUsed: 'base' | 'hierarchical';
  if (preferredModel === 'hierarchical' && hierModel) modelUsed = 'hierarchical';
  else if (preferredModel === 'base' && baseModel) modelUsed = 'base';
  else if (hierModel) modelUsed = 'hierarchical';
  else if (baseModel) modelUsed = 'base';
  else throw new Error('Train either the Base Model or Hierarchical Model before computing contributions.');

  const useTransformed =
    modelUsed === 'hierarchical' ? hierModel!.useTransformed : baseModel!.useTransformed;
  const adstockRates =
    modelUsed === 'hierarchical' ? hierModel!.adstockRates : baseModel!.adstockRates;
  const saturationHalfSat =
    modelUsed === 'hierarchical' ? hierModel!.saturationHalfSat : baseModel!.saturationHalfSat;
  const saturationShape =
    modelUsed === 'hierarchical' ? hierModel!.saturationShape : baseModel!.saturationShape;

  const prepared = buildTransformedRows(completeRows, {
    applyAdstock: useTransformed,
    applySaturation: useTransformed,
    adstockRates,
    saturationHalfSat,
    saturationShape,
  });

  const channelSpend: Record<ChannelKey, number> = {
    TV_Spend: 0,
    Social_Media: 0,
    Google_Ads: 0,
    Newspaper: 0,
  };
  const channelContrib: Record<ChannelKey, number> = {
    TV_Spend: 0,
    Social_Media: 0,
    Google_Ads: 0,
    Newspaper: 0,
  };

  let totalSales = 0;
  let baselineSales = 0;
  let totalPredictedSales = 0;

  const regMap = new Map<
    string,
    {
      region: string;
      baseline: number;
      TV_Spend: number;
      Social_Media: number;
      Google_Ads: number;
      Newspaper: number;
      totalPredicted: number;
      totalSpend: number;
    }
  >();

  const hierByRegion = new Map(
    (hierModel?.regionalEffects ?? []).map((r) => [r.region, r])
  );

  for (const item of prepared) {
    const r = item.row;
    totalSales += r.Sales as number;
    const reg = regMap.get(r.Region) ?? {
      region: r.Region,
      baseline: 0,
      TV_Spend: 0,
      Social_Media: 0,
      Google_Ads: 0,
      Newspaper: 0,
      totalPredicted: 0,
      totalSpend: 0,
    };

    let rowBaseline = 0;
    let rowPred = 0;

    if (modelUsed === 'hierarchical' && hierModel) {
      const regEff = hierByRegion.get(r.Region);
      rowBaseline = regEff ? regEff.effectiveIntercept : hierModel.globalIntercept;
      rowPred = rowBaseline;
      for (let i = 0; i < CHANNELS.length; i++) {
        const ch = CHANNELS[i];
        const slope = regEff
          ? regEff.effectiveSlopes[ch]
          : hierModel.globalCoefficients[i].estimate;
        const spend = Math.max(0, r[ch] as number);
        const contrib = slope * item.features[ch];
        channelSpend[ch] += spend;
        channelContrib[ch] += contrib;
        reg[ch] += contrib;
        reg.totalSpend += spend;
        rowPred += contrib;
      }
    } else if (baseModel) {
      rowBaseline = baseModel.intercept;
      rowPred = rowBaseline;
      for (let i = 0; i < CHANNELS.length; i++) {
        const ch = CHANNELS[i];
        const slope = baseModel.coefficients[i].estimate;
        const spend = Math.max(0, r[ch] as number);
        const contrib = slope * item.features[ch];
        channelSpend[ch] += spend;
        channelContrib[ch] += contrib;
        reg[ch] += contrib;
        reg.totalSpend += spend;
        rowPred += contrib;
      }
    }

    baselineSales += rowBaseline;
    totalPredictedSales += rowPred;
    reg.baseline += rowBaseline;
    reg.totalPredicted += rowPred;
    regMap.set(r.Region, reg);
  }

  const incrementalSales = CHANNELS.reduce((s, ch) => s + channelContrib[ch], 0);
  const totalMarketingSpend = CHANNELS.reduce((s, ch) => s + channelSpend[ch], 0);

  const channels = CHANNELS.map((ch) => {
    const spend = channelSpend[ch];
    const contrib = channelContrib[ch];
    const roas = spend > 0 ? contrib / spend : 0;
    const roiPct = spend > 0 ? ((contrib - spend) / spend) * 100 : 0;
    return {
      channel: ch,
      label: CHANNEL_LABELS[ch],
      spend: Math.round(spend),
      spendSharePct: totalMarketingSpend > 0 ? Math.round((spend / totalMarketingSpend) * 1000) / 10 : 0,
      contribution: Math.round(contrib),
      contributionShareOfTotalPct:
        totalPredictedSales !== 0 ? Math.round((contrib / totalPredictedSales) * 1000) / 10 : 0,
      contributionShareOfIncrementalPct:
        incrementalSales !== 0 ? Math.round((contrib / incrementalSales) * 1000) / 10 : 0,
      roas: Math.round(roas * 100) / 100,
      roiPct: Math.round(roiPct * 10) / 10,
    };
  });

  const regionalBreakdown = Array.from(regMap.values())
    .map((reg) => ({
      region: reg.region,
      baseline: Math.round(reg.baseline),
      TV_Spend: Math.round(reg.TV_Spend),
      Social_Media: Math.round(reg.Social_Media),
      Google_Ads: Math.round(reg.Google_Ads),
      Newspaper: Math.round(reg.Newspaper),
      totalPredicted: Math.round(reg.totalPredicted),
      totalSpend: Math.round(reg.totalSpend),
    }))
    .sort((a, b) => b.totalPredicted - a.totalPredicted);

  return {
    datasetId,
    modelUsed,
    totalSales: Math.round(totalSales),
    totalPredictedSales: Math.round(totalPredictedSales),
    baselineSales: Math.round(baselineSales),
    baselineSharePct:
      totalPredictedSales !== 0 ? Math.round((baselineSales / totalPredictedSales) * 1000) / 10 : 0,
    incrementalSales: Math.round(incrementalSales),
    incrementalSharePct:
      totalPredictedSales !== 0 ? Math.round((incrementalSales / totalPredictedSales) * 1000) / 10 : 0,
    totalMarketingSpend: Math.round(totalMarketingSpend),
    overallRoas: totalMarketingSpend > 0 ? Math.round((incrementalSales / totalMarketingSpend) * 100) / 100 : 0,
    overallRoiPct:
      totalMarketingSpend > 0
        ? Math.round(((incrementalSales - totalMarketingSpend) / totalMarketingSpend) * 1000) / 10
        : 0,
    channels,
    regionalBreakdown,
    assumptions: [
      `Model-based counterfactual attribution: each channel's contribution equals predicted Sales with observed spend minus predicted Sales with that channel set to zero.`,
      `Additivity assumption: marketing channels are modeled as additive conditional on the selected ${modelUsed === 'hierarchical' ? 'Hierarchical Mixed-Effects' : 'Base OLS'} specification${useTransformed ? ' with geometric adstock and Hill saturation.' : ' (linear, untransformed spend).'}`,
      `Observational caveat: regression coefficients reflect historical conditional associations, not randomized causal experiments. Omitted variables (pricing changes, competitor promotions, seasonality) can absorb into the intercept or correlated media slopes.`,
      `ROI figures assume 1 Sales unit = 1 currency unit of gross revenue; adjust unit revenue margin in Budget Allocation for profit-adjusted planning.`,
    ],
  };
}
