class Budget < ApplicationRecord
  def self.for(user) = where(user: user)
end
