class BackfillBudgets < ActiveRecord::Migration[8.0]
  def up
    Budget.update_all(active: true)
  end
end
