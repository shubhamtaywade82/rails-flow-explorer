// Ruby source for the YARD registry reader. It is embedded so the bundled rfe-mcp (dist/rfe-mcp.mjs) carries it.
// Run as `ruby - <registry-dir>`; see scan.ts. YARD loads registries with Marshal, which is only safe for a
// registry this tool generated for the current scan, so the caller must never pass a registry from a repository.
export const YARD_READER_SCRIPT = String.raw`require "json"
require "yard"

SUMMARY_LIMIT = 240
YARD::Registry.load!(ARGV.fetch(0))
objects = YARD::Registry.all(:class, :module).select(&:file).map do |obj|
  {
    path: obj.path,
    file: obj.file,
    line: obj.line,
    summary: obj.docstring.summary.to_s.gsub(/\s+/, " ").strip[0, SUMMARY_LIMIT].to_s,
  }
end
$stdout.write(JSON.generate({ objects: objects }))
`;
