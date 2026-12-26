// Ruby source for the constant-reference scanner. It is embedded so the bundled rfe-mcp (dist/rfe-mcp.mjs)
// carries it without a separate file. Run as `ruby - <repo-root> <target>...`; see scan.ts.
export const CONSTANT_REFERENCE_SCRIPT = String.raw`# Resolves constant references in a Rails repository with Prism, using lexical scope.
# Usage: ruby - <repo-root> [target-constant ...]
# Prints one JSON object: scanned file count, parse errors, and the references that resolve to the target
# (any of the targets, or any defined constant when no target is given).
require "json"
require "prism"

SKIP_DIRS = %w[node_modules vendor tmp log coverage public storage].freeze
ASSOCIATION_MACROS = %w[has_many has_one belongs_to has_and_belongs_to_many].freeze
MIXIN_MACROS = %w[include prepend extend].freeze

def relation_for(file, association: false)
  return "association_class_name" if association
  return "test" if file.start_with?("test/", "spec/")
  return "migration" if file.start_with?("db/migrate/")
  "code"
end

def candidates(raw, scope)
  return [raw.delete_prefix("::")] if raw.start_with?("::")
  scope.reverse.map { |outer| "#{outer}::#{raw}" } + [raw]
end

# Walks one file. Records constant definitions and unresolved references with the lexical scope at each site.
class ConstantCollector < Prism::Visitor
  attr_reader :file, :definitions, :definition_locations, :references

  def initialize(file)
    super()
    @file = file
    @scope = []
    @in_mixin = false
    @definitions = []
    @definition_locations = []
    @references = []
  end

  def visit_class_node(node)
    node.superclass&.accept(self)
    open_scope(node.constant_path, node) { node.body&.accept(self) }
  end

  def visit_module_node(node)
    open_scope(node.constant_path, node) { node.body&.accept(self) }
  end

  def visit_constant_write_node(node)
    name = node.name.to_s
    @definitions << (@scope.empty? ? name : "#{@scope.last}::#{name}")
    super
  end

  def visit_constant_read_node(node)
    record(node.name.to_s, node)
  end

  def visit_constant_path_node(node)
    raw = path_text(node)
    return super if raw.nil?
    record(raw, node)
  end

  def visit_call_node(node)
    if ASSOCIATION_MACROS.include?(node.name.to_s)
      class_name = association_class_name(node)
      record(class_name, node, association: true) if class_name
    elsif node.receiver.nil? && MIXIN_MACROS.include?(node.name.to_s)
      prev_mixin = @in_mixin
      @in_mixin = true
      begin
        super
      ensure
        @in_mixin = prev_mixin
      end
      return
    end
    super
  end

  private

  def open_scope(constant_path, node)
    raw = path_text(constant_path)
    return yield if raw.nil?
    full = raw.start_with?("::") ? raw.delete_prefix("::") : (@scope.empty? ? raw : "#{@scope.last}::#{raw}")
    @definitions << full
    @definition_locations << {
      name: full,
      file: @file,
      startLine: node.location.start_line,
      endLine: node.location.end_line,
    }
    @scope.push(full)
    begin
      yield
    ensure
      @scope.pop
    end
  end

  def record(raw, node, association: false)
    @references << {
      raw: raw,
      line: node.location.start_line,
      scope: @scope.dup,
      association: association,
      mixin: @in_mixin,
    }
  end

  # Text of a pure constant path such as A::B or ::A. The source slice is used because the accessors differ across
  # Prism versions (ConstantPathNode#name is absent in the Prism 0.19 bundled with Ruby 3.3).
  def path_text(node)
    return nil unless pure_constant_path?(node)
    node.is_a?(Prism::ConstantReadNode) ? node.name.to_s : node.slice.gsub(/\s+/, "")
  end

  def pure_constant_path?(node)
    case node
    when Prism::ConstantReadNode then true
    when Prism::ConstantPathNode then node.parent.nil? || pure_constant_path?(node.parent)
    else false
    end
  end

  def association_class_name(node)
    (node.arguments&.arguments || []).each do |arg|
      next unless arg.is_a?(Prism::KeywordHashNode)
      arg.elements.each do |el|
        next unless el.is_a?(Prism::AssocNode) && el.key.is_a?(Prism::SymbolNode) && el.key.unescaped == "class_name"
        return el.value.unescaped if el.value.is_a?(Prism::StringNode)
      end
    end
    nil
  end
end

def ruby_files(root)
  real_root = File.realpath(root)
  prefix = real_root.end_with?(File::SEPARATOR) ? real_root : "#{real_root}#{File::SEPARATOR}"
  Dir.glob("**/*.{rb,rake}", base: root).sort.select do |rel|
    full = File.join(root, rel)
    parts = rel.split("/")
    next false if parts.any? { |part| part.start_with?(".") || SKIP_DIRS.include?(part) }
    next false if File.symlink?(full)
    # Resolve parent directory symlinks as well as leaf symlinks so files outside root are never read.
    real_full = begin
      File.realpath(full)
    rescue Errno::ENOENT, Errno::ELOOP
      nil
    end
    real_full&.start_with?(prefix)
  end
end

def scan(root)
  parse_errors = []
  collectors = ruby_files(root).map do |rel|
    result = Prism.parse(File.read(File.join(root, rel)))
    parse_errors << rel if result.errors.any?
    collector = ConstantCollector.new(rel)
    result.value.accept(collector)
    collector
  end
  [collectors, parse_errors]
end

def resolve_all(collectors)
  defined = collectors.flat_map(&:definitions).to_set
  collectors.flat_map do |collector|
    collector.references.map do |ref|
      resolved = candidates(ref[:raw], ref[:scope]).find { |name| defined.include?(name) }
      next if resolved.nil?
      entry = { file: collector.file, line: ref[:line], raw: ref[:raw], resolved: resolved,
                relation: relation_for(collector.file, association: ref[:association]) }
      entry[:mixin] = true if ref[:mixin]
      entry
    end.compact
  end
end

if __FILE__ == $0
  root, *targets = ARGV
  abort "not a directory: #{root}" unless root && File.directory?(root)
  collectors, parse_errors = scan(root)
  refs = resolve_all(collectors)
  refs = refs.select { |ref| targets.include?(ref[:resolved]) } unless targets.empty?
  payload = {
    scannedFiles: collectors.size,
    definitionCount: collectors.sum { |c| c.definitions.size },
    parseErrors: parse_errors,
    references: refs,
  }
  payload[:definitions] = collectors.flat_map(&:definition_locations) if targets.empty?
  puts JSON.generate(payload)
end`;
