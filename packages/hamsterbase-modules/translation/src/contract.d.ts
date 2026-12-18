import type * as implementation from './index.js';
import type * as contract from './interface.js';

type Check<T extends typeof contract> = T;
type Exports = Check<typeof implementation>;
