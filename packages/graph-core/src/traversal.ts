/**
 * Public traversal surface for graph-core. The implementations live in focused
 * modules; this barrel keeps the `./traversal.js` export path stable for index.ts.
 */
export { sliceByMode } from "./slicing.js";
export { buildSequenceSteps } from "./sequence.js";
export { computeImpact } from "./impact.js";
export { mergeFeatureGraphs } from "./merge.js";
export { findShortestPath, findReachableTargets, findReachableSources } from "./reachability.js";
