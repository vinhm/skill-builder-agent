export interface CliMetadata {
  readonly name: string;
  readonly version: string;
}

export const CLI_METADATA: CliMetadata = {
  name: "skillbuilder",
  version: "0.1.0",
};

export async function runCli(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  if (argv.includes("--version") || argv.includes("-v")) {
    process.stdout.write(`${CLI_METADATA.name} ${CLI_METADATA.version}\n`);
    return 0;
  }
  process.stdout.write(`${CLI_METADATA.name} CLI v${CLI_METADATA.version}\n`);
  return 0;
}
