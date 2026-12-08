namespace :budgets do
  task reconcile: :environment do
    Budget.reconcile
  end
end
