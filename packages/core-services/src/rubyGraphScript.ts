// Ruby source for the standalone Ruby graph scanner (Prism). Embedded so the bundled rfe-mcp carries it.
// Run as `ruby - <repo-root>`; outputs JSON describing files, constants, methods, mixins, calls, requires, tests.
export const RUBY_GRAPH_SCRIPT = String.raw`require "json"
require "pathname"
require "prism"

SKIP_DIRS = %w[node_modules vendor tmp log coverage public storage .git].freeze
MIXINS = %w[include prepend extend].freeze
TEST_PATH = /(?:^|\/)(?:spec|test)\/|(?:_spec|_test)\.rb\z/.freeze

module ConstantPaths
  private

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

  def candidates_for(raw, scope)
    return [raw.delete_prefix("::")] if raw.start_with?("::")
    scope.reverse.map { |outer| "#{outer}::#{raw}" } + [raw]
  end

  def qualify(raw, scope)
    return raw.delete_prefix("::") if raw.start_with?("::")
    scope.empty? ? raw : "#{scope.last}::#{raw}"
  end
end

class GraphCollector < Prism::Visitor
  include ConstantPaths

  attr_reader :definitions, :requires

  def initialize(rel, root)
    super()
    @rel = rel
    @root = root
    @scope = []
    @def_stack = []
    @method_stack = []
    @class_method_depth = 0
    @definitions = []
    @requires = []
  end

  def visit_class_node(node)
    open_definition(node, "class", node.superclass)
  end

  def visit_module_node(node)
    open_definition(node, "module", nil)
  end

  def visit_singleton_class_node(node)
    @class_method_depth += 1
    begin
      node.expression&.accept(self)
      node.body&.accept(self) if node.body
    ensure
      @class_method_depth -= 1
    end
  end

  def visit_def_node(node)
    method = {
      "name" => node.name.to_s,
      "classMethod" => !node.receiver.nil? || @class_method_depth > 0,
      "startLine" => node.location.start_line,
      "endLine" => node.location.end_line,
      "parameters" => count_parameters(node.parameters),
      "calls" => [],
      "selfCalls" => [],
    }
    @def_stack.last["methods"] << method if @def_stack.any?
    @method_stack.push(method)
    node.body&.accept(self) if node.body
    @method_stack.pop
    nil
  end

  def visit_call_node(node)
    name = node.name.to_s
    record_require(node, name) if node.receiver.nil? && %w[require require_relative].include?(name)
    record_mixins(node) if node.receiver.nil? && MIXINS.include?(name) && @method_stack.empty? && @def_stack.any?
    record_call(node, name)
    super
  end

  private

  def open_definition(node, kind, superclass_node)
    raw = path_text(node.constant_path)
    full = raw ? qualify(raw, @scope) : nil
    definition = {
      "name" => full || "<anonymous@#{@rel}:#{node.location.start_line}>",
      "kind" => kind,
      "startLine" => node.location.start_line,
      "endLine" => node.location.end_line,
      "superclass" => superclass_ref(superclass_node),
      "mixins" => [],
      "calls" => [],
      "methods" => [],
    }
    @definitions << definition
    push_scope(full) do
      @def_stack.push(definition)
      node.body&.accept(self) if node.body
      @def_stack.pop
    end
  end

  def push_scope(full)
    @scope.push(full) if full
    begin
      yield
    ensure
      @scope.pop if full
    end
  end

  def superclass_ref(node)
    return nil unless node
    raw = path_text(node)
    return nil unless raw
    { "raw" => raw, "candidates" => candidates_for(raw, @scope), "line" => node.location.start_line }
  end

  def record_mixins(node)
    (node.arguments&.arguments || []).each do |arg|
      raw = path_text(arg)
      next unless raw
      @def_stack.last["mixins"] << {
        "kind" => node.name.to_s,
        "raw" => raw,
        "candidates" => candidates_for(raw, @scope),
        "line" => node.location.start_line,
      }
    end
  end

  def record_call(node, name)
    receiver = node.receiver
    if receiver.nil? || receiver.is_a?(Prism::SelfNode)
      current = @method_stack.last
      return unless current
      current["selfCalls"] << { "method" => name, "line" => node.location.start_line }
      return
    end
    raw = path_text(receiver)
    return unless raw
    ref = {
      "raw" => raw,
      "candidates" => candidates_for(raw, @scope),
      "method" => name,
      "line" => node.location.start_line,
    }
    @method_stack.last["calls"] << ref if @method_stack.last
    @def_stack.last["calls"] << ref if @def_stack.any?
  end

  def record_require(node, name)
    arg = node.arguments&.arguments&.first
    return unless arg.is_a?(Prism::StringNode)
    value = arg.unescaped
    resolved = resolve_require(value, name == "require_relative")
    @requires << { "file" => resolved, "name" => value, "line" => node.location.start_line } if resolved
  end

  def resolve_require(value, relative)
    bases = relative ? [File.join(File.dirname(@rel), value)] : [File.join("lib", value), value, File.join("app", value)]
    bases.each do |base|
      candidate = Pathname.new(base.end_with?(".rb") ? base : "#{base}.rb").cleanpath.to_s
      next if candidate.start_with?("..")
      return candidate if File.file?(File.join(@root, candidate))
    end
    nil
  end

  def count_parameters(params)
    return 0 unless params
    count = 0
    count += params.requireds.size if params.respond_to?(:requireds) && params.requireds
    count += params.optionals.size if params.respond_to?(:optionals) && params.optionals
    count += 1 if params.respond_to?(:rest) && params.rest
    count += params.posts.size if params.respond_to?(:posts) && params.posts
    count += params.keywords.size if params.respond_to?(:keywords) && params.keywords
    count += 1 if params.respond_to?(:keyword_rest) && params.keyword_rest
    count += 1 if params.respond_to?(:block) && params.block
    count
  end
end

class TestCollector < Prism::Visitor
  include ConstantPaths

  attr_reader :mentions

  def initialize
    super()
    @scope = []
    @mentions = []
  end

  def visit_class_node(node)
    with_scope(path_text(node.constant_path)) { node.body&.accept(self) }
  end

  def visit_module_node(node)
    with_scope(path_text(node.constant_path)) { node.body&.accept(self) }
  end

  def visit_constant_read_node(node)
    record(node.name.to_s, node)
    nil
  end

  def visit_constant_path_node(node)
    return super unless pure_constant_path?(node)
    record(path_text(node), node)
    nil
  end

  private

  def with_scope(raw)
    full = raw ? qualify(raw, @scope) : nil
    @scope.push(full) if full
    begin
      yield
    ensure
      @scope.pop if full
    end
  end

  def record(raw, node)
    @mentions << { "raw" => raw, "candidates" => candidates_for(raw, @scope), "line" => node.location.start_line }
  end
end

def ruby_files(root)
  Dir.glob("**/*.rb", base: root).sort.select do |rel|
    full = File.join(root, rel)
    parts = rel.split("/")
    !File.symlink?(full) && parts.none? { |part| part.start_with?(".") || SKIP_DIRS.include?(part) }
  end
end

def scan(root)
  files = []
  tests = {}
  parse_errors = []
  ruby_files(root).each do |rel|
    source = File.read(File.join(root, rel))
    parsed = Prism.parse(source)
    parse_errors << rel if parsed.errors.any?
    if TEST_PATH.match?(rel)
      collector = TestCollector.new
      parsed.value.accept(collector)
      tests[rel] = { "mentions" => collector.mentions }
    else
      visitor = GraphCollector.new(rel, root)
      parsed.value.accept(visitor)
      files << { "path" => rel, "requires" => visitor.requires, "definitions" => visitor.definitions }
    end
  end
  { "files" => files, "tests" => tests, "parseErrors" => parse_errors }
end

if __FILE__ == $0
  root = ARGV[0]
  abort "not a directory: #{root}" unless root && File.directory?(root)
  puts JSON.generate(scan(root))
end
`;
