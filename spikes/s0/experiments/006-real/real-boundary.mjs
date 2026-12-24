// Boundary results for the live path. Each step's return value is validated before the next step runs. A step that throws, or
// returns a value of an unexpected shape, stops the run with that step's stop name, before any claim or server start. Pure: no I/O.
//
// Every validator returns a list of problems. An empty list means the value has exactly the expected shape. A validator never
// throws, and it never trusts a property it has not checked.
import { isAbsolute } from 'node:path';
import { CALL_COUNT } from './real-pins.mjs';
import { EXECUTION_STAGE, isRunId } from './real-approval.mjs';
import { isConsumedToken } from './real-ledger.mjs';

// The nine local checks, in the order localChecks returns them. A test compares this list with the source of localChecks.
export const LOCAL_CHECK_NAMES = Object.freeze([
  'base_head_is_sha', 'checkout_clean_including_ignored_and_untracked', 'gemfile_and_lock_match_base', 'no_banner_text_in_tracked_rb',
  'ruby_3_4_9', 'bundler_2_6_9', 'bundle_check', 'gem_5_39_1_installed_locally', 'rg_14_1_0',
]);

const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
const isProblemList = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string' && item.trim() !== '');
const hasExactKeys = (value, keys) => {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
};

// The object is a plain object with exactly these keys, or the problem says which part is wrong.
function shape(value, keys, label) {
  if (!isPlain(value)) return [`${label} is not an object`];
  return hasExactKeys(value, keys) ? [] : [`${label} has unexpected fields`];
}

// The stop-coded refusal status. Its problems are strings, validated before they reach here.
export function refusal(stop, problems) {
  return { schema: 'real-run-status-v1', stop, stop_detail: problems.join('; '), calls_planned: CALL_COUNT, calls_made: 0, refused: true };
}

// Runs one boundary and validates what it returns. Returns { value } when the result is valid, otherwise { stop, problems }.
// It never throws: an exception from the boundary, or from its validator, is a refusal at this step.
export function runStep(stop, thunk, check) {
  let value;
  try {
    value = thunk();
  } catch (err) {
    return { stop, problems: [`${stop}: boundary raised ${err instanceof Error ? err.message : 'a non-error value'}`] };
  }
  let problems;
  try {
    problems = check(value);
  } catch {
    problems = null;
  }
  if (!isProblemList(problems)) return { stop, problems: [`${stop}: boundary result could not be validated`] };
  return problems.length ? { stop, problems } : { value };
}

// parseLiveArgs result: { ok, errors, options }. A refusal carries its reasons; a success carries exactly the four options.
export function checkParse(result) {
  const problems = shape(result, ['ok', 'errors', 'options'], 'argument result');
  if (problems.length) return problems;
  if (typeof result.ok !== 'boolean' || !isProblemList(result.errors)) return ['argument result has malformed fields'];
  if (!result.ok) {
    return result.errors.length > 0 && result.options === null ? [] : ['argument refusal has no reason, or carries options'];
  }
  if (result.errors.length > 0) return ['argument success carries errors'];
  return checkOptions(result.options);
}

function checkOptions(options) {
  if (!isPlain(options) || !hasExactKeys(options, ['run', 'runId', 'rawDir', 'ledgerDir'])) return ['argument options are malformed'];
  const valid = options.run === true && isRunId(options.runId)
    && typeof options.rawDir === 'string' && isAbsolute(options.rawDir)
    && typeof options.ledgerDir === 'string' && isAbsolute(options.ledgerDir);
  return valid ? [] : ['argument options are invalid'];
}

// validateLivePaths returns the path problems themselves. A non-empty list refuses, and a malformed list is reported as such.
export function checkPathList(list) {
  return isProblemList(list) ? list : ['path check result is not a list of problems'];
}

// loadVerifiedArtifacts result: { problems, matrix, groundTruth, oracle }. Artefacts are required when no problem is reported.
export function checkArtifacts(result) {
  const problems = shape(result, ['problems', 'matrix', 'groundTruth', 'oracle'], 'identity result');
  if (problems.length) return problems;
  if (!isProblemList(result.problems)) return ['identity result has a malformed problem list'];
  if (result.problems.length > 0) return [];
  return [result.matrix, result.groundTruth, result.oracle].every(isPlain) ? [] : ['identity result has no verified artefacts'];
}

// authorizeLiveRun result: { problems, authorization, approvals }. A refusal has no authorization. A success has exactly one
// execution authorization for this run, and it is an element of the approval chain it came from.
export function checkGate(result, runId) {
  const problems = shape(result, ['problems', 'authorization', 'approvals'], 'gate result');
  if (problems.length) return problems;
  if (!isProblemList(result.problems)) return ['gate result has a malformed problem list'];
  if (result.problems.length > 0) {
    return result.authorization === null && result.approvals === null ? [] : ['refused gate result carries an authorization'];
  }
  return checkAuthorization(result, runId);
}

function checkAuthorization({ authorization, approvals }, runId) {
  if (!isPlain(authorization) || authorization.stage !== EXECUTION_STAGE || authorization.run_id !== runId) {
    return ['gate result has no valid execution authorization for this run'];
  }
  return Array.isArray(approvals) && approvals.includes(authorization) ? [] : ['gate result approvals do not contain the authorization'];
}

// localChecks result: one boolean per named check, and no other field. A failing check is reported by failedChecks.
export function checkLocalShape(result) {
  const problems = shape(result, LOCAL_CHECK_NAMES, 'local check result');
  if (problems.length) return problems;
  return Object.values(result).every((value) => typeof value === 'boolean') ? [] : ['local check result has a non-boolean value'];
}

// The names of the checks that did not pass. Only a shape-valid result may be passed here.
export const failedChecks = (result) => Object.keys(result).filter((name) => result[name] !== true);

// claimAuthorization result: a success issued a token, and a refusal names its reasons. Anything else is malformed.
export function checkClaim(result) {
  if (!isPlain(result) || typeof result.ok !== 'boolean') return ['claim result is not a decision'];
  if (result.ok) {
    const valid = hasExactKeys(result, ['ok', 'token', 'record']) && isConsumedToken(result.token) && isPlain(result.record);
    return valid ? [] : ['claim result is not an issued consumed authorization'];
  }
  const valid = hasExactKeys(result, ['ok', 'problems']) && isProblemList(result.problems) && result.problems.length > 0;
  return valid ? [] : ['claim refusal has no reason'];
}
