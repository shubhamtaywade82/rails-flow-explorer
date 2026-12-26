// Ruby source for the complexity scanner. Embedded so the bundled rfe-mcp carries it without a separate file.
// Run as `ruby - <repo-root>`; outputs JSON with per-file/class/method complexity metrics.
export const COMPLEXITY_SCRIPT = String.raw`require "json"
require "prism"

SKIP_DIRS = %w[node_modules vendor tmp log coverage public storage .git].freeze

class ComplexityVisitor < Prism::Visitor
  attr_reader :classes

  def initialize(file)
    super()
    @file = file
    @classes = {}
    @current_class = nil
    @method_stack = []
    @nesting_depth = 0
  end

  def visit_class_node(node)
    name = constant_name(node.constant_path)
    @classes[name] ||= { lines: line_count(node), startLine: node.location.start_line, endLine: node.location.end_line, methods: {}, instanceVariables: 0 }
    prev = @current_class
    @current_class = name
    node.body&.accept(self)
    @current_class = prev
  end

  def visit_module_node(node)
    name = constant_name(node.constant_path)
    @classes[name] ||= { lines: line_count(node), startLine: node.location.start_line, endLine: node.location.end_line, methods: {}, instanceVariables: 0 }
    prev = @current_class
    @current_class = name
    node.body&.accept(self)
    @current_class = prev
  end

  def visit_def_node(node)
    name = node.name.to_s
    metric = {
      lines: line_count(node),
      cyclomatic: 1,
      parameters: count_parameters(node.parameters),
      nesting: 0,
      assignments: 0,
      startLine: node.location.start_line,
      endLine: node.location.end_line,
    }
    @method_stack.push(metric)
    prev_depth = @nesting_depth
    @nesting_depth = 0
    node.body&.accept(self) if node.body
    finished = @method_stack.pop
    @nesting_depth = prev_depth
    target = @current_class ? @classes[@current_class][:methods] : (@classes["<top>"] ||= { lines: 0, methods: {}, instanceVariables: 0 })[:methods]
    target[name] = finished
    if @current_class && finished[:assignments] > 0
      @classes[@current_class][:instanceVariables] += finished[:assignments]
    end
  end

  def visit_if_node(node)
    increment_cyclomatic
    # then branch
    enter_nesting do
      node.statements&.accept(self) if node.statements
    end
    # subsequent: elsif (IfNode) or else (ElseNode)
    case node.subsequent
    when Prism::IfNode
      visit_if_node(node.subsequent)
    when Prism::ElseNode
      enter_nesting do
        node.subsequent.statements&.accept(self) if node.subsequent.statements
      end
    end
  end

  def visit_unless_node(node)
    increment_cyclomatic
    enter_nesting do
      node.statements&.accept(self) if node.statements
    end
    if node.else_clause
      enter_nesting do
        node.else_clause.statements&.accept(self) if node.else_clause.statements
      end
    end
  end

  def visit_case_node(node)
    increment_cyclomatic
    node.conditions.each { increment_cyclomatic }
    enter_nesting do
      node.conditions.each { |c| c.accept(self) }
      node.else_clause&.accept(self) if node.else_clause
    end
    node.else_clause&.statements&.accept(self) if node.else_clause&.statements
  end

  def visit_when_node(node)
    node.statements&.accept(self)
  end

  def visit_and_node(node)
    increment_cyclomatic
    node.left&.accept(self)
    node.right&.accept(self)
  end

  def visit_or_node(node)
    increment_cyclomatic
    node.left&.accept(self)
    node.right&.accept(self)
  end

  def visit_ternary_node(node)  # IfNode with subsequent ElseNode in ternary form
    # ternary is parsed as IfNode, already handled
  end

  def visit_rescue_node(node)  # BeginNode contains rescue_clause
    # handled in visit_begin_node
  end

  def visit_begin_node(node)
    node.statements&.accept(self) if node.statements
    if node.rescue_clause
      increment_cyclomatic
      enter_nesting do
        node.rescue_clause.statements&.accept(self) if node.rescue_clause.statements
      end
      # chained rescue
      rc = node.rescue_clause.subsequent
      while rc.is_a?(Prism::RescueNode)
        increment_cyclomatic
        enter_nesting do
          rc.statements&.accept(self) if rc.statements
        end
        rc = rc.subsequent
      end
    end
    node.else_clause&.statements&.accept(self) if node.else_clause&.statements
    node.ensure_clause&.statements&.accept(self) if node.ensure_clause&.statements
  end

  def visit_while_node(node)
    increment_cyclomatic
    enter_nesting do
      node.statements&.accept(self) if node.statements
    end
  end

  def visit_until_node(node)
    increment_cyclomatic
    enter_nesting do
      node.statements&.accept(self) if node.statements
    end
  end

  def visit_for_node(node)
    increment_cyclomatic
    enter_nesting do
      node.statements&.accept(self) if node.statements
    end
  end

  def visit_instance_variable_write_node(node)
    current = @method_stack.last
    current[:assignments] += 1 if current
    node.value&.accept(self) if node.value.respond_to?(:accept)
  end

  def visit_instance_variable_and_write_node(node)
    current = @method_stack.last
    current[:assignments] += 1 if current
    super
  end

  def visit_instance_variable_or_write_node(node)
    current = @method_stack.last
    current[:assignments] += 1 if current
    super
  end

  private

  def constant_name(node)
    return "<anonymous>" unless node
    node.is_a?(Prism::ConstantReadNode) ? node.name.to_s : node.slice.gsub(/\s+/, "")
  end

  def line_count(node)
    node.location.end_line - node.location.start_line + 1
  end

  def count_parameters(params)
    return 0 unless params
    count = 0
    count += params.requireds.size if params.respond_to?(:requireds)
    count += params.optionals.size if params.respond_to?(:optionals)
    count += 1 if params.respond_to?(:rest) && params.rest
    count += params.keywords.size if params.respond_to?(:keywords)
    count += 1 if params.respond_to?(:keyword_rest) && params.keyword_rest
    count += 1 if params.respond_to?(:block) && params.block
    count
  end

  def increment_cyclomatic
    current = @method_stack.last
    current[:cyclomatic] += 1 if current
  end

  def enter_nesting
    current = @method_stack.last
    if current
      @nesting_depth += 1
      current[:nesting] = [@nesting_depth, current[:nesting]].max
    end
    yield
    @nesting_depth -= 1 if current
  end
end

def ruby_files(root)
  Dir.glob("**/*.{rb,rake}", base: root).sort.select do |rel|
    full = File.join(root, rel)
    parts = rel.split("/")
    !File.symlink?(full) && parts.none? { |part| part.start_with?(".") || SKIP_DIRS.include?(part) }
  end
end

def scan(root)
  results = {}
  ruby_files(root).each do |rel|
    full = File.join(root, rel)
    source = File.read(full)
    result = Prism.parse(source)
    next if result.errors.any?
    visitor = ComplexityVisitor.new(rel)
    result.value.accept(visitor)
    results[rel] = { classes: visitor.classes }
  end
  results
end

if __FILE__ == $0
  root = ARGV[0]
  abort "not a directory: #{root}" unless root && File.directory?(root)
  puts JSON.generate({ files: scan(root) })
end
`;