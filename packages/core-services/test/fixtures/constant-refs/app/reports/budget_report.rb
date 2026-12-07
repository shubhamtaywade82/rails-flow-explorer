module Reports
  class Budget
  end

  class Usage
    def query
      Budget.new
    end
  end
end
