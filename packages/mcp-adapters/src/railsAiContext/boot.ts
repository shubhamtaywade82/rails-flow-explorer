const ON = new Set(["true", "1", "yes", "on"]);
const OFF = new Set(["", "false", "0", "no", "off"]);

/**
 * Booting a Rails app runs that app's own code, so only the operator's environment asks for it. Nothing from the
 * analyzed repository is consulted. Unset means no boot.
 */
export function bootsApplications(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = env.RFE_BOOT_APP?.trim().toLowerCase() ?? "";
  if (ON.has(value)) return true;
  if (OFF.has(value)) return false;
  throw new Error(`RFE_BOOT_APP must be "true" or "false", got "${env.RFE_BOOT_APP}"`);
}

/** Said with every graph read without booting, so nobody takes it for what a running app reports. */
export const NOT_BOOTED_NOTE = "Static analysis only: RFE did not boot this application, so anything that exists only "
  + "once it runs (for example what metaprogramming generates) can be missing. Set RFE_BOOT_APP=true to boot it, "
  + "only for code you trust to run.";
