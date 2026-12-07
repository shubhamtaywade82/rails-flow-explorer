class User < ApplicationRecord
  has_many :budgets, class_name: "Budget", dependent: :destroy
end
