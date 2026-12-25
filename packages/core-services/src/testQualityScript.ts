// Ruby source for the test-quality scanner. Embedded so the bundled rfe-mcp carries it without a separate file.
// Run as `ruby - <repo-root>`; outputs JSON with per-test-file signals used for smell heuristics.
export const TEST_QUALITY_SCRIPT = String.raw`require "json"
require "prism"

SKIP_DIRS = %w[node_modules vendor tmp log coverage public storage .git].freeze
TEST_FILE = /(?:_spec|_test)\.rb\z/.freeze
TEST_CALLS = %w[it specify example scenario test].freeze
DIRECT_ASSERTIONS = %w[assert refute].freeze
DIRECT_PREFIXES = %w[assert_ refute_ must_ wont_].freeze
MOCK_CALLS = %w[receive double instance_double class_double object_double spy stub].freeze
SETUP_CALLS = %w[before setup].freeze
TEARDOWN_CALLS = %w[after teardown].freeze
SHARED_SCOPES = %w[all context suite].freeze

class TestVisitor < Prism::Visitor
  attr_reader :test_methods, :assertions, :mocks, :shared_state_writes, :order_dependence_hooks
  attr_accessor :has_setup, :has_teardown

  def initialize
    super()
    @test_methods = 0
    @assertions = 0
    @mocks = 0
    @shared_state_writes = 0
    @order_dependence_hooks = 0
    @has_setup = false
    @has_teardown = false
  end

  def visit_call_node(node)
    name = node.name.to_s
    count_test_dsl(node, name)
    count_assertion(node, name)
    count_mock(name)
    count_hook(node, name)
    super
  end

  def visit_def_node(node)
    name = node.name.to_s
    @test_methods += 1 if name.start_with?("test_")
    @has_setup = true if name == "setup"
    @has_teardown = true if name == "teardown"
    super
  end

  def visit_class_variable_write_node(node)
    @shared_state_writes += 1
    super
  end

  def visit_class_variable_or_write_node(node)
    @shared_state_writes += 1
    super
  end

  def visit_class_variable_and_write_node(node)
    @shared_state_writes += 1
    super
  end

  def visit_global_variable_write_node(node)
    @shared_state_writes += 1
    super
  end

  def visit_global_variable_or_write_node(node)
    @shared_state_writes += 1
    super
  end

  def visit_global_variable_and_write_node(node)
    @shared_state_writes += 1
    super
  end

  private

  def count_test_dsl(_node, name)
    @test_methods += 1 if TEST_CALLS.include?(name)
  end

  def count_assertion(node, name)
    if DIRECT_ASSERTIONS.include?(name) || DIRECT_PREFIXES.any? { |prefix| name.start_with?(prefix) }
      @assertions += 1
    elsif %w[to not_to to_not].include?(name) && expectation_receiver?(node.receiver)
      @assertions += 1 unless receive_expectation?(node)
    elsif %w[should should_not].include?(name)
      @assertions += 1
    end
  end

  def expectation_receiver?(receiver)
    receiver.is_a?(Prism::CallNode) && %w[expect is_expected].include?(receiver.name.to_s)
  end

  def receive_expectation?(node)
    first_arg = node.arguments&.arguments&.first
    first_arg.is_a?(Prism::CallNode) && first_arg.name.to_s == "receive"
  end

  def count_mock(name)
    @mocks += 1 if MOCK_CALLS.include?(name)
  end

  def count_hook(node, name)
    @has_setup = true if SETUP_CALLS.include?(name)
    @has_teardown = true if TEARDOWN_CALLS.include?(name)
    @order_dependence_hooks += 1 if %w[before after].include?(name) && shared_scope?(node)
  end

  def shared_scope?(node)
    args = node.arguments&.arguments || []
    args.any? { |arg| arg.is_a?(Prism::SymbolNode) && SHARED_SCOPES.include?(arg.unescaped) }
  end
end

def test_files(root)
  Dir.glob("**/*.rb", base: root).sort.select do |rel|
    full = File.join(root, rel)
    parts = rel.split("/")
    TEST_FILE.match?(rel) && !File.symlink?(full) && parts.none? { |part| part.start_with?(".") || SKIP_DIRS.include?(part) }
  end
end

def scan(root)
  results = {}
  test_files(root).each do |rel|
    source = File.read(File.join(root, rel))
    parsed = Prism.parse(source)
    next if parsed.errors.any?
    visitor = TestVisitor.new
    parsed.value.accept(visitor)
    results[rel] = {
      testMethods: visitor.test_methods,
      assertions: visitor.assertions,
      mocks: visitor.mocks,
      hasSetup: visitor.has_setup,
      hasTeardown: visitor.has_teardown,
      sharedStateWrites: visitor.shared_state_writes,
      orderDependenceHooks: visitor.order_dependence_hooks,
    }
  end
  results
end

if __FILE__ == $0
  root = ARGV[0]
  abort "not a directory: #{root}" unless root && File.directory?(root)
  puts JSON.generate({ files: scan(root) })
end
`;
