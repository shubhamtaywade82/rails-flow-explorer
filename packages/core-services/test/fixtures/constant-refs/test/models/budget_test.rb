require "test_helper"

class BudgetTest < ActiveSupport::TestCase
  test "creates" do
    assert Budget.create!(amount: 1)
  end
end
