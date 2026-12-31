import {
  calcSMA,
  calcEMA,
  calcBollinger,
  calcMACD,
  calcKD,
  calcRSI,
  calcAll,
} from './indicators.js';
import { calcQuickDiagnosis } from './quick_diag.js';
import {
  HORIZON_TIMEFRAMES,
  rollupCandles,
  normalizeBias,
  normalizeHorizonsObject,
  normalizeHorizonTargets,
  calcMultiHorizonMetrics,
} from './horizons.js';

export {
  calcSMA,
  calcEMA,
  calcBollinger,
  calcMACD,
  calcKD,
  calcRSI,
  calcAll,
  calcQuickDiagnosis,
  HORIZON_TIMEFRAMES,
  rollupCandles,
  normalizeBias,
  normalizeHorizonsObject,
  normalizeHorizonTargets,
  calcMultiHorizonMetrics,
};

export const Indicators = {
  calcSMA,
  calcEMA,
  calcBollinger,
  calcMACD,
  calcKD,
  calcRSI,
  calcAll,
  calcQuickDiagnosis,
  HORIZON_TIMEFRAMES,
  rollupCandles,
  normalizeBias,
  normalizeHorizonsObject,
  normalizeHorizonTargets,
  calcMultiHorizonMetrics,
};
