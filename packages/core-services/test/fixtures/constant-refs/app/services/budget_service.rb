class BudgetService
  def total
    Budget.sum(:amount) # Budget comment is not a reference
  end
end
