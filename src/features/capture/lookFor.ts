import type { LookAnalysis, LookParams, LutData } from '../../engine/types';
import { engine } from '../../workers/engineClient';

export const buildPortableFor = (analysis: LookAnalysis, params: LookParams): Promise<LutData> =>
  engine().buildPortable(analysis, params, 'high');
