import cases from './cases';
import type { Case } from './cases';


declare const BUILD_LABEL: string;


// One bundle per build under test, each with its own copy of the runtime; ./driver interleaves them
((globalThis as { BUILDS?: Record<string, (() => Case)[]> }).BUILDS ??= {})[BUILD_LABEL] = cases;
